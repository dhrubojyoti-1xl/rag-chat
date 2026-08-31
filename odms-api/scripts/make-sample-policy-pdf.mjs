// Generates a sample Policy Template PDF that contains REAL AcroForm text fields
// named exactly as the policy-template engine expects. Upload the output on the
// Policy Templates page and it will auto-fill on download.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import fs from 'fs';

const FIELDS = [
  { name: 'company_name',  label: 'Company Name:' },
  { name: 'mobile_number', label: 'Mobile Number:' },
  { name: 'address',       label: 'Address:' },
  { name: 'email_id',      label: 'Email ID:' },
  { name: 'date',          label: 'Date:' },
  { name: 'year',          label: 'Year:' },
];

const doc  = await PDFDocument.create();
const page = doc.addPage([595, 842]); // A4
const font = await doc.embedFont(StandardFonts.Helvetica);
const form = doc.getForm();

page.drawText('Policy Template (sample — fillable AcroForm fields)', {
  x: 50, y: 790, size: 15, font, color: rgb(0.1, 0.1, 0.1),
});

let y = 720;
for (const f of FIELDS) {
  page.drawText(f.label, { x: 50, y: y + 4, size: 12, font });
  const tf = form.createTextField(f.name);          // <-- a REAL form field
  tf.addToPage(page, { x: 190, y, width: 320, height: 22, borderWidth: 1 });
  tf.setText('');
  tf.updateAppearances(font);
  y -= 55;
}

const out = 'C:/Users/HP/Downloads/policy-template-with-fields.pdf';
fs.writeFileSync(out, await doc.save());
console.log('Wrote', out);
