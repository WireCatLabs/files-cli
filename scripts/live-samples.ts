// The synthetic documents scripts/live.sh syncs and finds: one of each format a notes folder reads, and a picture of a
// word for OCR. Written into the folder given, which the live check makes and removes.
//   node --experimental-strip-types scripts/live-samples.ts <folder>
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { docxOf, pdfOf, pngOf, xlsxOf } from "../src/testing/office.ts"

const folder = process.argv[2]
if (!folder) throw new Error("usage: live-samples.ts <folder>")
mkdirSync(join(folder, "Documents"), { recursive: true })
const samples: Record<string, string | Buffer> = {
  "Documents/audit.pdf": pdfOf("Harbour audit is due Friday"),
  "Documents/plan.docx": docxOf(["Delivery plan", "Harbour trucks on Monday"]),
  "Documents/cranes.xlsx": xlsxOf("Cranes", [
    ["Item", "Amount"],
    ["Harbour crane", "1200"],
  ]),
  "Documents/costs.csv": "item,cost\nHarbour oil,40\n",
  "Documents/todo.txt": "Harbour glass\n",
  "Documents/scan.pdf": pdfOf(""),
  "Documents/sign.png": pngOf("RENTAL"),
}
for (const [path, content] of Object.entries(samples)) writeFileSync(join(folder, path), content)
