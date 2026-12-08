import { formatInr, sumInrAmounts } from "./money.ts";
import type { CommandCenterMetricsDto, FdrInstrumentDto } from "./types.ts";

export type ReportExportType = "portfolio_digest" | "maturity_schedule";
export type ReportExportFormat = "csv" | "pdf";

export const MAX_CSV_EXPORT_ROWS = 1000;
export const MAX_PDF_EXPORT_ROWS = 200;

const FORMULA_PREFIX_RE = /^[\s\u0000-\u001F]*[=+\-@\t\r]/;

/**
 * Escapes spreadsheet formula injection (=, +, -, @, \t, \r, including leading-whitespace bypasses)
 * and encodes a single cell safely under RFC 4180 CSV rules.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  let text = String(value).replace(/\r\n/g, " ").replace(/[\r\n]+/g, " ");
  if (FORMULA_PREFIX_RE.test(text)) {
    text = `'${text}`;
  }
  if (/[",\t]/.test(text) || text.startsWith(" ") || text.endsWith(" ")) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function classifyHorizon(daysToMaturity: number): string {
  if (daysToMaturity <= 0) return "OVERDUE";
  if (daysToMaturity <= 30) return "CRITICAL_30D";
  if (daysToMaturity <= 60) return "WARNING_60D";
  if (daysToMaturity <= 90) return "HORIZON_90D";
  return "LONG_TERM";
}

function selectReportInstruments(
  payload: CommandCenterMetricsDto,
  reportType: ReportExportType,
  maxRows: number
): { rows: FdrInstrumentDto[]; truncated: boolean; totalMatched: number } {
  let base = [...(payload.instruments || [])];
  if (reportType === "maturity_schedule") {
    base = base
      .filter(
        (inst) =>
          inst.daysToMaturity <= 90 ||
          inst.renewalState === "RENEWAL_REQUESTED" ||
          inst.administrativeState === "MATURED_PENDING_ACTION"
      )
      .sort((a, b) => a.daysToMaturity - b.daysToMaturity);
  } else {
    base.sort((a, b) => a.fdrNumber.localeCompare(b.fdrNumber));
  }

  const totalMatched = base.length;
  const rows = base.slice(0, maxRows);
  return {
    rows,
    truncated: totalMatched > rows.length,
    totalMatched,
  };
}

function formatDateIsoDate(iso?: string | null): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10);
}

function sanitizeAsciiPdfText(input: string): string {
  return input
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function truncateField(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  if (maxLen <= 3) return value.slice(0, maxLen);
  return `${value.slice(0, maxLen - 3)}...`;
}

export interface CsvExportResult {
  csv: string;
  rowCount: number;
  totalMatched: number;
  truncated: boolean;
}

/**
 * Generates an RFC 4180 CSV report from authoritative Command Center metrics.
 * Strips storage keys, checksums, internal credentials, and user PII; protects all cells
 * against CSV formula injection; embeds synthetic provenance warnings when applicable.
 */
export function buildFdrReportCsv(params: {
  reportType: ReportExportType;
  payload: CommandCenterMetricsDto;
  exportedBy: string;
  exportedRole: string;
  generatedAt?: Date;
  maxRows?: number;
}): CsvExportResult {
  const maxRows = Math.min(params.maxRows ?? MAX_CSV_EXPORT_ROWS, MAX_CSV_EXPORT_ROWS);
  const { rows, truncated, totalMatched } = selectReportInstruments(
    params.payload,
    params.reportType,
    maxRows
  );
  const generatedAtIso = (params.generatedAt ?? new Date()).toISOString();
  const isSynthetic = params.payload.source === "synthetic_seed";
  const provenanceNotice = isSynthetic
    ? "SYNTHETIC_DEMO_MODE - NOT AUTHORIZED FOR STATUTORY AUDIT"
    : "LIVE_POSTGRESQL";

  const headers = [
    "report_type",
    "fdr_number",
    "institution_name",
    "bank_name",
    "ifsc_code",
    "branch_location",
    "principal_inr",
    "interest_rate_pct",
    "issue_date",
    "maturity_date",
    "days_to_maturity",
    "maturity_horizon",
    "lien_marked",
    "verification_state",
    "administrative_state",
    "renewal_state",
    "open_alerts_count",
    "data_source",
    "provenance_notice",
    "exported_at_utc",
    "exported_by",
    "exported_role",
  ];

  const lines: string[] = [headers.map(sanitizeCsvCell).join(",")];

  for (const inst of rows) {
    const line = [
      params.reportType,
      inst.fdrNumber,
      inst.institutionName,
      inst.bankName,
      inst.ifscCode,
      inst.branchName,
      inst.amount.toFixed(2),
      inst.interestRate.toFixed(2),
      formatDateIsoDate(inst.issueDate),
      formatDateIsoDate(inst.maturityDate),
      inst.daysToMaturity,
      classifyHorizon(inst.daysToMaturity),
      inst.isLienMarked ? "YES" : "NO",
      inst.verificationState,
      inst.administrativeState,
      inst.renewalState,
      inst.alertsCount,
      params.payload.source,
      provenanceNotice,
      generatedAtIso,
      params.exportedBy,
      params.exportedRole,
    ]
      .map(sanitizeCsvCell)
      .join(",");
    lines.push(line);
  }

  return {
    csv: lines.join("\r\n") + "\r\n",
    rowCount: rows.length,
    totalMatched,
    truncated,
  };
}

export interface PdfExportResult {
  buffer: Buffer;
  rowCount: number;
  totalMatched: number;
  truncated: boolean;
  pageCount: number;
}

/**
 * Generates a self-contained binary PDF 1.4 regulatory report without external native binaries.
 */
export function buildFdrReportPdfBuffer(params: {
  reportType: ReportExportType;
  payload: CommandCenterMetricsDto;
  exportedBy: string;
  exportedRole: string;
  generatedAt?: Date;
  maxRows?: number;
}): PdfExportResult {
  const maxRows = Math.min(params.maxRows ?? MAX_PDF_EXPORT_ROWS, MAX_PDF_EXPORT_ROWS);
  const { rows, truncated, totalMatched } = selectReportInstruments(
    params.payload,
    params.reportType,
    maxRows
  );
  const generatedAt = params.generatedAt ?? new Date();
  const isSynthetic = params.payload.source === "synthetic_seed";

  const title =
    params.reportType === "maturity_schedule"
      ? "AICTE FDR GUARDIAN AI - STATUTORY MATURITY ESCALATION BRIEF"
      : "AICTE FDR GUARDIAN AI - REGULATORY PORTFOLIO DIGEST";

  const capitalSum = sumInrAmounts(rows.map((r) => r.amount));
  const istTime = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(generatedAt);

  const summaryLines: string[] = [
    title,
    `Scope: ${params.payload.scope.institutionName || "Scoped Portfolio"}`,
    `Data Source: ${isSynthetic ? "SYNTHETIC_DEMO_MODE (NON-PRODUCTION FIXTURES)" : "LIVE POSTGRESQL LEDGER"}`,
    `Generated (IST): ${istTime} | Exported By: ${params.exportedBy} (${params.exportedRole})`,
    `Portfolio Active Capital: ${formatInr(params.payload.overview.totalPledgedCapital).replace(/[^\x20-\x7E]/g, "INR ")} | Active Instruments: ${params.payload.overview.activeInstrumentCount} | Lien Rate: ${params.payload.overview.lienConfirmationRate}%`,
    `Statement Subset: ${rows.length} of ${totalMatched} matched records | Subset Capital: INR ${capitalSum.numberValue.toLocaleString("en-IN")}${truncated ? " [BOUNDED CAP APPLIED]" : ""}`,
  ];

  if (isSynthetic) {
    summaryLines.push(
      "WARNING: SYNTHETIC DEMONSTRATION DATA ACTIVE - NOT VALID FOR STATUTORY COMPLIANCE AUDIT."
    );
  }

  summaryLines.push(
    "-----------------------------------------------------------------------------------------------------------------"
  );
  summaryLines.push(
    "FDR NUMBER               | INSTITUTION                   | BANK (IFSC)              | PRINCIPAL INR  | MATURITY   | LIEN | STATE"
  );
  summaryLines.push(
    "-----------------------------------------------------------------------------------------------------------------"
  );

  const dataLines: string[] =
    rows.length === 0
      ? ["No matching instruments present in the authorized institutional scope."]
      : rows.map((r) => {
          const fdrCol = truncateField(r.fdrNumber, 24).padEnd(24, " ");
          const instCol = truncateField(r.institutionName, 29).padEnd(29, " ");
          const bankCol = truncateField(`${r.bankName} (${r.ifscCode})`, 24).padEnd(24, " ");
          const amtCol = r.amount.toFixed(0).padStart(14, " ");
          const matCol = `${formatDateIsoDate(r.maturityDate)}`.padEnd(10, " ");
          const lienCol = (r.isLienMarked ? "YES " : "NO  ").padEnd(4, " ");
          const stateCol = truncateField(`${r.verificationState}/${r.administrativeState}`, 22);
          return `${fdrCol} | ${instCol} | ${bankCol} | ${amtCol} | ${matCol} | ${lienCol} | ${stateCol}`;
        });

  const LINES_PER_PAGE = 44;
  const pages: string[][] = [];

  // Build page 1 with summary + leading data lines, subsequent pages with table header + lines
  const firstPageCapacity = Math.max(8, LINES_PER_PAGE - summaryLines.length - 1);
  const firstSlice = dataLines.slice(0, firstPageCapacity);
  pages.push([...summaryLines, ...firstSlice]);

  let offset = firstSlice.length;
  while (offset < dataLines.length) {
    const slice = dataLines.slice(offset, offset + (LINES_PER_PAGE - 4));
    pages.push([
      `${title} (Cont.)`,
      "FDR NUMBER               | INSTITUTION                   | BANK (IFSC)              | PRINCIPAL INR  | MATURITY   | LIEN | STATE",
      "-----------------------------------------------------------------------------------------------------------------",
      ...slice,
    ]);
    offset += slice.length;
  }

  // Construct minimal valid PDF 1.4 objects in Landscape Letter (792 x 612 pt)
  const objects: string[] = [];
  // Object 1: Catalog
  objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  const fontObjNum = 3;
  const pageObjNums: number[] = [];
  const firstPageObjNum = 4;

  // Placeholder for Pages object 2 (filled after pageObjNums computed)
  objects.push("");
  // Object 3: Courier fixed-width font for clean tabular alignment
  objects.push(
    `${fontObjNum} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n`
  );

  for (let p = 0; p < pages.length; p++) {
    const pageObjNum = firstPageObjNum + p * 2;
    const contentObjNum = pageObjNum + 1;
    pageObjNums.push(pageObjNum);

    const streamLines = ["BT", "/F1 6.6 Tf", "24 576 Td", "11.5 TL"];
    for (let i = 0; i < pages[p].length; i++) {
      const safeLine = sanitizeAsciiPdfText(pages[p][i]);
      if (i === 0) {
        streamLines.push(`(${safeLine}) Tj`);
      } else {
        streamLines.push(`T* (${safeLine}) Tj`);
      }
    }
    streamLines.push("T* (Generated by FDR Guardian AI - Controlled Authorized Export) Tj");
    streamLines.push("ET");
    const streamBody = streamLines.join("\n");

    objects.push(
      `${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 792 612] /Resources << /Font << /F1 ${fontObjNum} 0 R >> >> /Contents ${contentObjNum} 0 R >>\nendobj\n`
    );
    objects.push(
      `${contentObjNum} 0 obj\n<< /Length ${Buffer.byteLength(streamBody, "ascii")} >>\nstream\n${streamBody}\nendstream\nendobj\n`
    );
  }

  objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums
    .map((n) => `${n} 0 R`)
    .join(" ")}] /Count ${pageObjNums.length} >>\nendobj\n`;

  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "binary")];
  let byteOffset = chunks[0].length;
  const offsets: number[] = [0];

  for (const objStr of objects) {
    offsets.push(byteOffset);
    const buf = Buffer.from(objStr, "ascii");
    chunks.push(buf);
    byteOffset += buf.length;
  }

  const xrefOffset = byteOffset;
  const xrefLines = [`xref\n0 ${offsets.length}\n0000000000 65535 f \n`];
  for (let i = 1; i < offsets.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  const trailer =
    xrefLines.join("") +
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(trailer, "ascii"));

  return {
    buffer: Buffer.concat(chunks),
    rowCount: rows.length,
    totalMatched,
    truncated,
    pageCount: pages.length,
  };
}
