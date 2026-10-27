import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { receiptsToCsv, type CsvReceipt } from '@/domain/csv';
import { todayIso } from '@/domain/parser/dates';

export async function exportReceiptsCsv(rows: CsvReceipt[]): Promise<void> {
  const file = new File(Paths.cache, `receiptly-export-${todayIso()}.csv`);
  if (file.exists) file.delete();
  file.create();
  file.write(receiptsToCsv(rows));
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: 'Export receipts', UTI: 'public.comma-separated-values-text' });
}
