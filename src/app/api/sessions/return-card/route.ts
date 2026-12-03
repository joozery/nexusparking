import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { COOKIE_NAME, verifyToken } from '@/lib/auth'
import { parkingMutation } from '@/lib/parkingMutation'
import { connectDB } from '@/lib/mongodb'
import { ParkingSession } from '@/models/ParkingSession'
import { ParkingQueue } from '@/models/ParkingQueue'
import { Shift } from '@/models/Shift'
import { CustomerRegistration } from '@/models/CustomerRegistration'

async function operator() {
  const token = (await cookies()).get(COOKIE_NAME)?.value
  return token ? verifyToken(token) : null
}

export async function GET(req: NextRequest) {
  if (!await operator()) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const uid = req.nextUrl.searchParams.get('uid')?.trim()
  if (!uid) return NextResponse.json({ error: 'กรุณาระบุบัตร' }, { status: 400 })
  await connectDB()
  const visit = await ParkingSession.findOne({ cardUid: uid, status: { $ne: 'void' } }).sort({ entryTime: -1, _id: -1 }).lean()
  if (!visit || visit.status === 'active' || !(visit.lostCard || visit.lostFine > 0 || visit.status === 'lost')) return NextResponse.json(null)
  if (await Shift.exists({ 'cardRefunds.sessionId': String(visit._id) })) return NextResponse.json(null)
  const dueAt = visit.exitTime ? new Date(new Date(visit.exitTime).getTime() + 3 * 24 * 60 * 60 * 1000) : null
  return NextResponse.json({ _id: visit._id, cardUid: visit.cardUid, plate: visit.plate, cardType: visit.cardType, exitTime: visit.exitTime, lostFine: visit.lostFine, cancelled: Boolean(dueAt && new Date() >= dueAt), dueAt })
}

export const POST = parkingMutation(async (req: NextRequest) => {
  const user = await operator()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await req.json()
  if (!/^[a-f\d]{24}$/i.test(body.sessionId ?? '') || !['cash', 'qr'].includes(body.paymentMethod)) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 })
  const visit = await ParkingSession.findById(body.sessionId).lean()
  if (!visit || !['completed', 'lost'].includes(visit.status) || !(visit.lostCard || visit.lostFine > 0 || visit.status === 'lost')) return NextResponse.json({ error: 'ไม่พบรายการบัตรหายที่รับเงินแล้ว' }, { status: 409 })
  if (visit.exitTime && new Date() >= new Date(new Date(visit.exitTime).getTime() + 3 * 24 * 60 * 60 * 1000)) return NextResponse.json({ error: 'บัตรนี้ถูกยกเลิกการใช้งานแล้ว ไม่สามารถคืนค่าปรับอัตโนมัติ' }, { status: 409 })
  if (await Shift.exists({ 'cardRefunds.sessionId': body.sessionId })) return NextResponse.json({ error: 'รายการนี้คืนบัตรและคืนเงินแล้ว' }, { status: 409 })
  const latest = await ParkingSession.findOne({ cardUid: visit.cardUid, status: { $ne: 'void' } }).sort({ entryTime: -1, _id: -1 }).lean()
  if (String(latest?._id) !== body.sessionId || await ParkingQueue.exists({ cardUid: visit.cardUid, status: 'waiting' })) return NextResponse.json({ error: 'บัตรนี้มีการใช้งานใหม่แล้ว กรุณาตรวจสอบรายการ' }, { status: 409 })
  const amount = Math.max(0, visit.lostFine || 0)
  const customerRef = typeof body.customerRef === 'string' ? body.customerRef.trim().toUpperCase() : ''
  const registration = customerRef ? await CustomerRegistration.findOne({ refCode: customerRef, kind: 'return', plate: visit.plate }).select('refCode fullName bankName accountName accountNumber').lean() : null
  if (body.paymentMethod === 'qr' && !registration) return NextResponse.json({ error: 'กรุณาค้นหาและตรวจสอบเลข Ref การคืนบัตรให้ตรงกับทะเบียน' }, { status: 400 })
  const status = body.paymentMethod === 'qr' ? 'pending' : 'completed'
  // Ledger and shift cash movement are one atomic write, including on standalone MongoDB.
  const shift = await Shift.findOneAndUpdate(
    { operatorId: user.sub, status: 'active', 'cardRefunds.sessionId': { $ne: body.sessionId } },
    { $push: { cardRefunds: { sessionId: body.sessionId, cardUid: visit.cardUid, plate: visit.plate, amount, paymentMethod: body.paymentMethod, status, refundedAt: new Date(), operatorId: user.sub, customerRef: registration?.refCode, customerName: registration?.fullName, bankName: registration?.bankName, accountName: registration?.accountName, accountNumber: registration?.accountNumber } },
      ...(status === 'completed' ? { $inc: { [body.paymentMethod === 'cash' ? 'cashAmount' : 'qrAmount']: -amount, totalAmount: -amount } } : {}) },
    { new: true },
  )
  if (!shift) return NextResponse.json({ error: 'กรุณาเปิดกะก่อนคืนเงิน' }, { status: 409 })
  return NextResponse.json({ amount, paymentMethod: body.paymentMethod, status, customerRef: registration?.refCode, customerName: registration?.fullName })
})

export const PATCH = parkingMutation(async (req: NextRequest) => {
  const user = await operator()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await req.json()
  if (!/^[a-f\d]{24}$/i.test(body.sessionId ?? '')) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 })
  const shift = await Shift.findOne({ 'cardRefunds.sessionId': body.sessionId, 'cardRefunds.status': 'pending' })
  if (!shift) return NextResponse.json({ error: 'ไม่พบรายการโอนที่รอดำเนินการ' }, { status: 404 })
  const refund = shift.cardRefunds?.find(item => item.sessionId === body.sessionId && item.status === 'pending')
  if (!refund) return NextResponse.json({ error: 'ไม่พบรายการโอนที่รอดำเนินการ' }, { status: 404 })
  refund.status = 'completed'
  refund.transferredAt = new Date()
  shift.cashAmount -= refund.paymentMethod === 'cash' ? refund.amount : 0
  shift.qrAmount -= refund.paymentMethod === 'qr' ? refund.amount : 0
  shift.totalAmount -= refund.amount
  await shift.save()
  return NextResponse.json({ success: true, transferredAt: refund.transferredAt })
})
