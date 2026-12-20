import { PDFDocument, rgb, StandardFonts } from 'pdf-lib'

const clinics = [
  ['Dr. Maya Patel', 'Willow Family Clinic', '18 Willow Street, Brookfield'],
  ['Dr. Daniel Chen', 'Northstar Diagnostics', '74 Park Avenue, Fairview'],
  ['Dr. Aisha Kapoor', 'Clearview Dermatology', '21 Birch Road, Brookfield'],
  ['Dr. James Wilson', 'Summit Imaging Centre', '42 King Street, Westwood'],
  ['Dr. Priya Rao', 'Lakeside Medical Centre', '24 Lake Road, Brookfield'],
  ['Dr. Arjun Mehta', 'Willow Dental Clinic', '10 Willow Street, Brookfield'],
  ['Dr. Leila Khan', 'Harbour Eye Clinic', '93 Bay Road, Fairview'],
]
const examples = [
  ['General consultation', 0, 0, 0],
  ['Complete blood count', 1, 1, 2],
  ['Skin care prescription', 0, 2, 5],
  ['Chest X-ray', 2, 3, 9],
  ['Lipid profile', 1, 1, 14],
  ['Eye examination', 3, 6, 18],
  ['Dental consultation', 0, 5, 21],
  ['Annual health check', 3, 4, 27],
  ['Follow-up consultation', 0, 0, 34],
  ['Vitamin D test', 1, 1, 42],
  ['Knee MRI', 2, 3, 52],
  ['Allergy consultation', 0, 2, 56],
  ['Thyroid panel', 1, 1, 69],
  ['Travel consultation', 0, 4, 75],
  ['Ultrasound report', 2, 3, 80],
  ['Dental X-ray', 2, 5, 86],
  ['Vision prescription', 0, 6, 104],
  ['Iron studies', 1, 1, 119],
  ['Routine checkup', 0, 4, 138],
  ['Glucose test', 1, 1, 150],
]
export const kinds = ['Prescription', 'Lab report', 'Imaging', 'Other']
const navy = rgb(0.09, 0.17, 0.31),
  blue = rgb(0.12, 0.34, 0.78),
  gray = rgb(0.31, 0.39, 0.5)
export async function samplePDF(d, count = 1) {
  const pdf = await PDFDocument.create()
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  for (let i = 1; i <= count; i++) {
    const page = pdf.addPage([580, 750])
    const draw = (s, y, size = 14, color = navy, font) =>
      page.drawText(s, { x: 46, y, size, color, font })
    page.drawRectangle({ x: 0, y: 744, width: 580, height: 6, color: blue })
    draw(d.clinic, 675, 24, blue, bold)
    draw('Address: ' + d.address, 646, 13, gray)
    draw(d.doctor, 620, 16, navy, bold)
    page.drawLine({ start: { x: 46, y: 595 }, end: { x: 534, y: 595 }, color: gray, thickness: 0.5 })
    draw(d.kind.toUpperCase(), 548, 13, blue, bold)
    draw(d.title, 507, 23, navy, bold)
    if (d.date) draw('Date: ' + d.date, 469)
    draw('Patient: Alex Morgan (fictional)', 443)
    draw('Page ' + i + ' of ' + count, 412, 12, gray)
    draw(i === 1 ? 'Visit summary' : 'Additional information', 347, 16, navy, bold)
    draw('Training document for filing and retrieval testing.', 315)
    draw('No medical instructions or real results are included.', 289)
    page.drawRectangle({ x: 40, y: 40, width: 500, height: 48, color: rgb(0.93, 0.96, 1) })
    draw('HEALTHFILE    /    FICTIONAL SAMPLE ONLY', 60, 12, blue, bold)
  }
  return Buffer.from(await pdf.save())
}
export async function samples(today) {
  return Promise.all(
    examples.map(async ([title, k, c, age], index) => {
      const [doctor, clinic, address] = clinics[c]
      const day = (n) => new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10)
      const d = {
        title,
        kind: kinds[k],
        doctor,
        clinic,
        address,
        date: index === 11 ? '' : day(age + (index % 4)),
        tags: '',
        starred: [1, 4, 8, 10].includes(index),
        review: [5, 11].includes(index),
      }
      const file = await samplePDF(d, index === 1 ? 2 : 1)
      if (d.review) Object.assign(d, { date: '', doctor: '', clinic: '', address: '' })
      return { d, file, added: day(age) }
    }),
  )
}
