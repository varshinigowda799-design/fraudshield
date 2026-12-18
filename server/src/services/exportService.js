const PDFDocument = require('pdfkit');

/**
 * Escapes CSV cell values and neutralizes spreadsheet formula injection (=, +, -, @, \t, \r).
 */
const escapeCsvValue = (value) => {
  if (value === null || value === undefined) return '""';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  str = str.replace(/"/g, '""');
  return `"${str}"`;
};

/**
 * Builds a formula-injection-safe CSV string for transaction exports.
 * Excludes unnecessary personal/sensitive fields.
 */
const buildTransactionsCsv = (transactions = []) => {
  const headers = [
    'Transaction ID',
    'Amount (USD)',
    'Transaction Type',
    'Risk Score',
    'Risk Level',
    'Status',
    'Location',
    'Triggered Fraud Rules',
    'Timestamp (UTC)',
  ];

  const rows = transactions.map((tx) => {
    const ruleSummary = (tx.triggeredRules || [])
      .map((r) => `${r.ruleName} (+${r.points})`)
      .join('; ');

    return [
      escapeCsvValue(tx.transactionId),
      escapeCsvValue(Number(tx.amount || 0).toFixed(2)),
      escapeCsvValue(tx.transactionType),
      escapeCsvValue(tx.riskScore),
      escapeCsvValue(tx.riskLevel),
      escapeCsvValue(tx.status),
      escapeCsvValue(tx.location),
      escapeCsvValue(ruleSummary || 'None'),
      escapeCsvValue(tx.timestamp ? new Date(tx.timestamp).toISOString() : ''),
    ].join(',');
  });

  return [headers.map(escapeCsvValue).join(','), ...rows].join('\r\n');
};

/**
 * Streams a formatted PDF investigation report into an Express response.
 */
const streamInvestigationPdf = (res, { transaction, alert, logs = [] }) => {
  const doc = new PDFDocument({ margin: 48, size: 'A4' });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="FraudShield_Report_${transaction.transactionId}.pdf"`
  );

  doc.pipe(res);

  doc.fontSize(20).fillColor('#0f172a').text('FraudShield Investigation Report');
  doc
    .fontSize(10)
    .fillColor('#475569')
    .text(`Generated: ${new Date().toISOString()}`)
    .moveDown();

  doc
    .fontSize(13)
    .fillColor('#3b0764')
    .text('Transaction Summary')
    .moveDown(0.3);

  doc
    .fontSize(10)
    .fillColor('#1e293b')
    .text(`Transaction ID: ${transaction.transactionId}`)
    .text(`Amount: $${Number(transaction.amount || 0).toFixed(2)} (${transaction.transactionType})`)
    .text(`Risk Score: ${transaction.riskScore} / 100 (${transaction.riskLevel} Risk)`)
    .text(`Status: ${transaction.status}`)
    .text(`Location: ${transaction.location}`)
    .text(`Device ID: ${transaction.deviceId}`)
    .text(`Timestamp (UTC): ${new Date(transaction.timestamp).toISOString()}`)
    .moveDown();

  if (alert) {
    doc.fontSize(13).fillColor('#3b0764').text('Linked Security Alert').moveDown(0.3);
    doc
      .fontSize(10)
      .fillColor('#1e293b')
      .text(`Alert ID: ${alert.alertId}`)
      .text(`Severity: ${alert.severity}`)
      .text(`Alert Status: ${alert.status}`)
      .text(`Created: ${new Date(alert.createdAt).toISOString()}`)
      .moveDown();
  }

  doc.fontSize(13).fillColor('#3b0764').text('Triggered Fraud Rules').moveDown(0.3);
  if (transaction.triggeredRules?.length > 0) {
    transaction.triggeredRules.forEach((rule) => {
      doc
        .fontSize(10)
        .fillColor('#1e293b')
        .text(`• ${rule.ruleName} (+${rule.points} pts): ${rule.description}`)
        .moveDown(0.2);
    });
  } else {
    doc.fontSize(10).fillColor('#475569').text('No fraud rules were triggered.');
  }
  doc.moveDown();

  doc.fontSize(13).fillColor('#3b0764').text('Investigation Audit History').moveDown(0.3);
  if (logs.length > 0) {
    logs.forEach((entry) => {
      const investigatorName = entry.investigator?.name || 'System';
      doc
        .fontSize(10)
        .fillColor('#1e293b')
        .text(
          `[${new Date(entry.createdAt).toISOString()}] ${investigatorName} — ${entry.actionType} (${entry.decision}): ${entry.notes}`
        )
        .moveDown(0.25);
    });
  } else {
    doc.fontSize(10).fillColor('#475569').text('No investigation logs recorded yet.');
  }

  doc.end();
};

module.exports = {
  escapeCsvValue,
  buildTransactionsCsv,
  streamInvestigationPdf,
};
