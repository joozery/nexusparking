import mongoose from 'mongoose'
import { GridFSBucket, ObjectId } from 'mongodb'
import sharp from 'sharp'

const GRIDFS_PREFIX = 'gridfs:'

function bucket() {
  const db = mongoose.connection.db
  if (!db) throw new Error('ฐานข้อมูลยังไม่พร้อมใช้งาน')
  return new GridFSBucket(db, { bucketName: 'customer_registration_files' })
}

export async function saveCustomerRegistrationImage(file: File, ref: string, label: string) {
  if (!file.type.startsWith('image/')) throw new Error('รองรับเฉพาะไฟล์รูปภาพ')
  if (file.size > 8 * 1024 * 1024) throw new Error('รูปภาพต้องมีขนาดไม่เกิน 8 MB')
  const id = new ObjectId()
  const buffer = await sharp(Buffer.from(await file.arrayBuffer())).rotate().webp({ quality: 82 }).toBuffer()
  const upload = bucket().openUploadStreamWithId(id, `${ref}_${label}.webp`, { metadata: { refCode: ref, label, contentType: 'image/webp' } })
  await new Promise<void>((resolve, reject) => {
    upload.once('finish', resolve)
    upload.once('error', reject)
    upload.end(buffer)
  })
  return `${GRIDFS_PREFIX}${id.toHexString()}`
}

export async function deleteCustomerRegistrationFile(value: string) {
  if (!value.startsWith(GRIDFS_PREFIX)) return
  const id = value.slice(GRIDFS_PREFIX.length)
  if (ObjectId.isValid(id)) await bucket().delete(new ObjectId(id)).catch(() => {})
}

export async function readCustomerRegistrationFile(value: string) {
  if (!value.startsWith(GRIDFS_PREFIX)) return null
  const id = value.slice(GRIDFS_PREFIX.length)
  if (!ObjectId.isValid(id)) return null
  const chunks: Buffer[] = []
  const download = bucket().openDownloadStream(new ObjectId(id))
  await new Promise<void>((resolve, reject) => {
    download.on('data', chunk => chunks.push(Buffer.from(chunk)))
    download.once('end', resolve)
    download.once('error', reject)
  })
  const file = await bucket().find({ _id: new ObjectId(id) }).next()
  return { body: Buffer.concat(chunks), contentType: String(file?.metadata?.contentType || 'application/octet-stream') }
}
