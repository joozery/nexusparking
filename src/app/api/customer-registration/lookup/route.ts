import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { COOKIE_NAME, verifyToken } from '@/lib/auth'
import { connectDB } from '@/lib/mongodb'
import { CustomerRegistration } from '@/models/CustomerRegistration'
import { isRefCodeForKind } from '@/lib/refCode'

export async function GET(req: NextRequest) {
  const token = (await cookies()).get(COOKIE_NAME)?.value
  if (!token || !verifyToken(token)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const refCode = new URL(req.url).searchParams.get('ref')?.trim().toUpperCase() ?? ''
  const kind = new URL(req.url).searchParams.get('kind') === 'return' ? 'return' : 'lost'
  if (!isRefCodeForKind(refCode, kind)) return NextResponse.json({ error: `กรุณากรอกเลข Ref รูปแบบ ${kind === 'return' ? 'TR-123456' : 'LT-123456'}` }, { status: 400 })
  await connectDB()
  const row = await CustomerRegistration.findOne({ refCode, kind }).select('refCode fullName firstName lastName phone bankName accountName accountNumber idNumber vehicleType plate province vehicleBrand vehicleModel vehicleColor entryDate consentAccepted verifiedAt').lean()
  if (!row) return NextResponse.json({ error: 'ไม่พบข้อมูลจากเลข Ref นี้' }, { status: 404 })
  return NextResponse.json({ ...row, verifiedAt: row.verifiedAt ?? null })
}
