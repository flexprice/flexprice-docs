const customer = { id: 'cust_northwind', name: 'Northwind Traders' };
const invoices = ['100.00', '40.00'].map((amount, i) => ({
	id: 'inv_' + i, invoice_number: 'INV-100' + (i + 1), customer_id: customer.id, customer,
	invoice_status: 'FINALIZED', payment_status: 'PENDING', amount_remaining: amount, currency: 'usd',
}));
const evidence = { source: 'rules', confidence: 95, signals: ['Invoice numbers in the narration'] };
const row = {
	index: 1, status: 'new', payer: 'Northwind Traders', amount: '150.00', currency: 'usd',
	value_date: '2026-05-04T00:00:00Z', narration: 'Northwind Traders INV-1001 INV-1002',
};
const file = {
	file_name: 'May transfers.csv', file_sha256: 'a'.repeat(64),
	headers: ['Date', 'Description', 'Credit'], date_order: 'day_first',
	mapping: { date: 'Date', narration: 'Description', credit: 'Credit' },
	rows: [row], counts: { new: 1 }, detected_currency: 'usd',
};
const line = {
	id: 'bt_transfer', file_name: file.file_name, file_sha256: file.file_sha256,
	value_date: row.value_date, amount: row.amount, currency: row.currency, payer_name: row.payer,
	narration: row.narration, source: 'statement_upload', reconciliation_status: 'pending',
	classification: 'overpayment', classified_at: row.value_date,
	suggestions: [
		{ type: 'customer', customer: { candidates: [{ customer_id: customer.id, name: customer.name, evidence }] } },
		{ type: 'invoice', invoice: {
			invoices: invoices.map(i => ({ invoice_id: i.id, invoice_number: i.invoice_number, amount: i.amount_remaining })),
			unapplied_amount: '10.00', evidence,
		} },
	],
};

module.exports = {
	routes: ({ listResponse }) => [
		{ path: '/settings/feature_configs', respond: () => ({ key: 'feature_configs', value: { transactions: { enabled: true } } }) },
		{ path: '/transactions', respond: () => ({ items: [line], pagination: { total: 1 }, summary: {
			counts: { all: 1, needs_review: 1, matched: 0, excluded: 0 },
			needs_review_amount: { usd: row.amount }, available_currencies: ['usd'],
		} }) },
		{ path: '/transactions/imports/preview', method: 'POST', respond: () => file },
		{ path: '/invoices/search', method: 'POST', respond: () => listResponse(invoices) },
		{ path: '/customers/search', method: 'POST', respond: () => listResponse([customer]) },
	],
	async run({ page, goto, shot }) {
		await goto('/collections/cash-application');
		await page.getByRole('button', { name: 'Upload statement' }).click({ timeout: 15000 });
		await page.getByLabel('Statement file').setInputFiles({
			name: file.file_name, mimeType: 'text/csv',
			buffer: Buffer.from('Date,Description,Credit\n04/05/2026,' + row.narration + ',' + row.amount),
		});
		await page.getByRole('button', { name: 'Import 1 transaction' }).waitFor({ timeout: 5000 });
		await shot('statement-preview');
		await page.keyboard.press('Escape');
		await page.locator('tbody tr[data-row-id="bt_transfer"] td').first().click({ timeout: 5000 });
		await page.getByRole('dialog').getByText('What we found').waitFor({ timeout: 5000 });
		await shot('invoice-split', { fitDrawer: true });
	},
};
