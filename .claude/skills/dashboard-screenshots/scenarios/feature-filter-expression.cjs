// The Create Feature page with a filter expression, for docs/product-catalogue/features/filter-expression
// (event image_render, SUM of images, counted from 14:00 to 22:00 UTC).
// Run with TZ=America/New_York: the field shows what 18:00 on the reader's clock is in UTC.
// Produces add-expression. Crop it to the Event card.
const EXPRESSION = 'event.hour >= 14 && event.hour < 22';

module.exports = {
	routes: () => [
		{
			method: 'POST',
			path: '/events/query',
			respond: () => ({
				events: [
					{
						id: 'evt_docs_1',
						event_name: 'image_render',
						external_customer_id: 'acme',
						source: 'api',
						timestamp: '2026-12-07T15:04:00Z',
						properties: { images: 4, model: 'large' },
					},
				],
				has_more: false,
			}),
		},
	],

	async run({ goto, page, field, choose, shot }) {
		await goto('/features/new');
		await field(page, 'Name').waitFor();
		await field(page, 'Name').fill('Image Renders (Peak)');
		await page.getByRole('radio', { name: /Metered/ }).check();
		await field(page, 'Event name').fill('image_render');
		await choose(page, 'Aggregation', 'Sum');
		await field(page, 'Event field').fill('images');
		await page.getByRole('button', { name: 'Add expression' }).click();
		await page.getByRole('textbox', { name: 'Filter expression' }).fill(EXPRESSION);
		await shot('add-expression', { fitTo: page.locator('form') });
	},
};
