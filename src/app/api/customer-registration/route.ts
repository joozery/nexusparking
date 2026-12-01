import { randomInt } from 'node:crypto'
import fs from 'fs/promises'
import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { COOKIE_NAME, verifyToken } from '@/lib/auth'
import { connectDB } from '@/lib/mongodb'
import { CustomerFormLink } from '@/models/CustomerFormLink'
import { CustomerRegistration } from '@/models/CustomerRegistration'
import { deleteCustomerRegistrationFile, saveCustomerRegistrationImage } from '@/lib/customerRegistrationFiles'
import { refPrefix } from '@/lib/refCode'


export async function GET(req: NextRequest) {
  const token = (await cookies()).get(COOKIE_NAME)?.value
  const user = token ? verifyToken(token) : null
  if (!user || !['admin', 'superadmin'].includes(user.role)) return NextResponse.json({ error: 'ไม่มีสิทธิ์เข้าถึงข้อมูล' }, { status: 403 })
  await connectDB()
  const kind = new URL(req.url).searchParams.get('kind') === 'return' ? 'return' : 'lost'
  const rows = await CustomerRegistration.find({ kind })
    .select('refCode fullName phone firstName lastName bankName accountName accountNumber idNumber vehicleType plate province vehicleBrand vehicleModel vehicleColor entryDate consentAccepted verifiedAt createdAt')
    .sort({ createdAt: -1 }).limit(200).lean()
  return NextResponse.json({ registrations: rows })
}

export async function DELETE(req: NextRequest) {
  const token = (await cookies()).get(COOKIE_NAME)?.value
  const user = token ? verifyToken(token) : null
  if (!user || !['admin', 'superadmin'].includes(user.role)) return NextResponse.json({ error: 'ไม่มีสิทธิ์ลบข้อมูล' }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  const refCode = typeof body.refCode === 'string' ? body.refCode.trim().toUpperCase() : ''
  if (!/^(?:LT|TR|A20)-[0-9]{6}$/.test(refCode)) return NextResponse.json({ error: 'เลข Ref ไม่ถูกต้อง' }, { status: 400 })
  await connectDB()
  const row = await CustomerRegistration.findOne({ refCode }).select('idCardPhotoPath vehicleRegistrationPhotoPath vehiclePhotoPath').lean()
  if (!row) return NextResponse.json({ error: 'ไม่พบข้อมูลรายการนี้' }, { status: 404 })
  const paths = [row.idCardPhotoPath, row.vehicleRegistrationPhotoPath, row.vehiclePhotoPath].filter((value): value is string => Boolean(value))
  await Promise.all(paths.map(async value => {
    await deleteCustomerRegistrationFile(value)
    if (!value.startsWith('gridfs:')) await fs.unlink(value).catch(() => {})
  }))
  await CustomerRegistration.deleteOne({ refCode })
  return NextResponse.json({ success: true, refCode })
}

function clean(value: FormDataEntryValue | null, max: number) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

async function saveImage(file: File, ref: string, label: string) {
  if (!file.type.startsWith('image/')) throw new Error('รองรับเฉพาะไฟล์รูปภาพ')
  if (file.size > 8 * 1024 * 1024) throw new Error('รูปภาพต้องมีขนาดไม่เกิน 8 MB')
  return saveCustomerRegistrationImage(file, ref, label)
}

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData()
    const slug = clean(form.get('slug'), 32)
    const firstName = clean(form.get('firstName'), 60)
    const lastName = clean(form.get('lastName'), 60)
    const fullName = clean(form.get('fullName'), 120) || `${firstName} ${lastName}`.trim()
    const phone = clean(form.get('phone'), 30)
    const bankName = clean(form.get('bankName'), 80)
    const accountName = clean(form.get('accountName'), 120)
    const accountNumber = clean(form.get('accountNumber'), 30).replace(/\D/g, '')
    const accountNumberConfirm = clean(form.get('accountNumberConfirm'), 30).replace(/\D/g, '')
    const idNumber = clean(form.get('idNumber'), 30)
    const vehicleType = clean(form.get('vehicleType'), 40)
    const plate = clean(form.get('plate'), 30)
    const province = clean(form.get('province'), 60)
    const vehicleBrand = clean(form.get('vehicleBrand'), 60)
    const vehicleModel = clean(form.get('vehicleModel'), 60)
    const vehicleColor = clean(form.get('vehicleColor'), 30)
    const entryDate = clean(form.get('entryDate'), 20)
    const consentAccepted = form.get('consentAccepted') === 'true'
    const privacyAccepted = form.get('privacyAccepted') === 'true'
    const idCard = form.get('idCardPhoto')
    const vehiclePhoto = form.get('vehicleRegistrationPhoto')
    const carPhoto = form.get('vehiclePhoto')
    const missingCommon = [
      !slug && 'slug',
      !firstName && 'firstName',
      !lastName && 'lastName',
      !fullName && 'fullName',
      !phone && 'phone',
      !plate && 'plate',
      !consentAccepted && 'consentAccepted',
      !privacyAccepted && 'privacyAccepted',
    ].filter(Boolean) as string[]
    const missingLost = [
      !idNumber && 'idNumber',
      !vehicleType && 'vehicleType',
      !province && 'province',
      !vehicleBrand && 'vehicleBrand',
      !vehicleColor && 'vehicleColor',
      !(idCard instanceof File) && 'idCardPhoto',
      !(vehiclePhoto instanceof File) && 'vehicleRegistrationPhoto',
      !(carPhoto instanceof File) && 'vehiclePhoto',
    ].filter(Boolean) as string[]
    if (missingCommon.length > 0) {
      return NextResponse.json({ error: `ข้อมูลผู้แจ้งไม่ครบ: ${missingCommon.join(', ')}`, missingFields: missingCommon }, { status: 400 })
    }
    if (!/^[0-9]{4,32}$/.test(slug)) return NextResponse.json({ error: 'ลิงก์แบบฟอร์มไม่ถูกต้อง' }, { status: 400 })

    await connectDB()
    const link = await CustomerFormLink.findOne({ slug, active: true }).lean()
    if (!link) return NextResponse.json({ error: 'ลิงก์นี้ไม่พร้อมใช้งาน' }, { status: 404 })
    const isReturn = link.kind === 'return'
    if (isReturn && (!bankName || !accountName || !/^\d{6,20}$/.test(accountNumber) || accountNumber !== accountNumberConfirm)) {
      return NextResponse.json({ error: 'กรุณากรอกข้อมูลบัญชีให้ครบ และตรวจสอบเลขบัญชีให้ตรงกัน' }, { status: 400 })
    }
    if (!isReturn && (!entryDate || missingLost.length > 0)) {
      const missingFields = [...(!entryDate ? ['entryDate'] : []), ...missingLost]
      return NextResponse.json({ error: `ข้อมูลรถหรือเอกสารไม่ครบ: ${missingFields.join(', ')}`, missingFields }, { status: 400 })
    }

    let refCode = ''
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const candidate = `${refPrefix(link.kind)}-${String(randomInt(100000, 1000000))}`
      if (!await CustomerRegistration.exists({ refCode: candidate })) { refCode = candidate; break }
    }
    if (!refCode) return NextResponse.json({ error: 'สร้างเลข Ref ไม่สำเร็จ กรุณาลองใหม่' }, { status: 503 })

    let idCardPhotoPath = ''
    let vehicleRegistrationPhotoPath = ''
    let vehiclePhotoPath = ''
    try {
      if (!isReturn) {
        idCardPhotoPath = await saveImage(idCard as File, refCode, 'id-card')
        vehicleRegistrationPhotoPath = await saveImage(vehiclePhoto as File, refCode, 'vehicle')
        vehiclePhotoPath = await saveImage(carPhoto as File, refCode, 'vehicle-photo')
      }
      await CustomerRegistration.create({ kind: link.kind, refCode, linkSlug: slug, fullName, phone, firstName, lastName, bankName, accountName, accountNumber, idNumber, vehicleType, plate, province, vehicleBrand, vehicleModel, vehicleColor, entryDate, consentAccepted, privacyAccepted, privacyAcceptedAt: new Date(), idCardPhotoPath, vehicleRegistrationPhotoPath, vehiclePhotoPath })
    } catch (error) {
      await deleteCustomerRegistrationFile(idCardPhotoPath)
      await deleteCustomerRegistrationFile(vehicleRegistrationPhotoPath)
      await deleteCustomerRegistrationFile(vehiclePhotoPath)
      throw error
    }
    return NextResponse.json({ success: true, refCode, createdAt: new Date().toISOString() })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'บันทึกข้อมูลไม่สำเร็จ' }, { status: 400 })
  }
}
