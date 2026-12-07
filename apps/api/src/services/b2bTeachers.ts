/**
 * Tilora Teachers B2B Dashboard & Homework Excel/CSV Exporter (Section 1.3 & 5.2).
 */
export interface StudentSpeakingRow {
  studentId: string;
  displayName: string;
  groupName: string;
  cefrLevel: string;
  avgIntelligibilityPct: number;
  completedMinutes: number;
  topWeakRuleId: number | null;
  lastActiveDate: string;
}

function escapeCsvCell(value: string | number | null): string {
  const raw = value === null ? '' : String(value);
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replaceAll('"', '""')}"`;
  }
  return raw;
}

/**
 * Generates an Excel-compatible UTF-8 BOM CSV report for B2B language centers.
 */
export function buildB2BStudentsCsv(rows: StudentSpeakingRow[]): string {
  const headers = [
    'Student ID',
    'Student Name',
    'Group',
    'Estimated CEFR',
    'Avg Intelligibility (%)',
    'Speaking Minutes',
    'Weakest Uzbek L1 Rule ID',
    'Last Active',
  ];

  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(
      [
        escapeCsvCell(row.studentId),
        escapeCsvCell(row.displayName),
        escapeCsvCell(row.groupName),
        escapeCsvCell(row.cefrLevel),
        escapeCsvCell(row.avgIntelligibilityPct),
        escapeCsvCell(row.completedMinutes),
        escapeCsvCell(row.topWeakRuleId),
        escapeCsvCell(row.lastActiveDate),
      ].join(','),
    );
  }

  // UTF-8 BOM ensures Excel opens Cyrillic/Uzbek Latin characters cleanly
  return `\uFEFF${lines.join('\r\n')}`;
}
