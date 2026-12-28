// A metered feature with a filter expression, for docs/product-catalogue/features/filter-expression
// (event image_render, SUM of images, counted from 14:00 to 22:00 UTC).
// Produces add-expression, expression-error, saved-expression and edit-expression.
const EXPRESSION = 'event.hour >= 14 && event.hour < 22';

module.exports = {
	// The field shows what 18:00 on the reader's clock is in UTC.
	timezone: 'America/New_York',
	// The refused save in expression-error.
	expectedErrors: ['Failed to load resource: the server responded with a status of 400'],

	routes: ({ listResponse, example }) => {
		const saved = { status: 'published', environment_id: example.environmentId, tenant_id: example.tenantId, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', created_by: example.userId, updated_by: example.userId };
		const feature = {
			...saved,
			id: 'feat_docs_peak',
			name: 'Image Renders (Peak)',
			description: '',
			lookup_key: 'image-renders-peak',
			type: 'metered',
			metadata: {},
			unit_singular: 'image',
			unit_plural: 'images',
			meter_id: 'meter_docs_peak',
			meter: { ...saved, id: 'meter_docs_peak', name: 'Image Renders (Peak)', event_name: 'image_render', aggregation: { type: 'SUM', field: 'images' }, filters: [], filter_expression: EXPRESSION, reset_usage: 'BILLING_PERIOD' },
		};
		const event = { id: 'evt_docs_1', event_name: 'image_render', external_customer_id: 'acme', source: 'api', timestamp: '2026-12-07T15:04:00Z', properties: { images: 4, model: 'large' } };
		return [
			{ method: 'POST', path: '/events/query', respond: () => ({ events: [event], has_more: false }) },
			{ method: 'POST', path: '/features/search', respond: () => listResponse([feature]) },
		];
	},

	async run({ goto, page, field, choose, shot }) {
		const card = (title) => page.locator('section', { has: page.getByRole('heading', { name: title, exact: true }) });
		const expression = page.getByRole('textbox', { name: 'Filter expression' });
		const form = page.locator('form');

		await goto('/features/new');
		await field(page, 'Name').waitFor();
		await field(page, 'Name').fill('Image Renders (Peak)');
		await page.getByRole('radio', { name: /Metered/ }).check();
		await field(page, 'Event name').fill('image_render');
		await choose(page, 'Aggregation', 'Sum');
		await field(page, 'Event field').fill('images');
		await page.getByRole('button', { name: 'Add expression' }).click();
		await expression.fill(EXPRESSION);
		await page.getByRole('button', { name: 'Insert event.property("model")' }).waitFor();
		await shot('add-expression', { fitTo: form, cropTo: card('Event') });

		// Answered here, not in `routes`, which can only send a 200.
		await page.route('**/v1/features', (route) =>
			route.fulfill({
				status: 400,
				headers: { 'access-control-allow-origin': '*' },
				contentType: 'application/json',
				body: JSON.stringify({
					code: 'validation_error',
					message: 'The filter expression is not valid. Please check its syntax.',
					http_status_code: 400,
					details: { error: "undefined field 'huor' at character 6", expression: 'event.huor >= 14' },
				}),
			}),
		);
		await expression.fill('event.huor >= 14');
		await page.getByRole('button', { name: 'Create feature' }).click();
		await card('Event').getByText("Undefined field 'huor'").waitFor();
		await shot('expression-error', { fitTo: form, cropTo: card('Event') });

		await goto('/features/feat_docs_peak');
		await page.getByRole('tab', { name: 'Information' }).click();
		await shot('saved-expression', { cropTo: card('Metering') });

		await page.getByRole('button', { name: 'More actions' }).click();
		await page.getByRole('menuitem', { name: 'Edit details' }).click();
		await expression.fill('event.hour >= 13 && event.hour < 21');
		await page.getByRole('button', { name: 'Insert event.property("model")' }).waitFor();
		await shot('edit-expression', { fitTo: form, cropTo: card('Event') });
	},
};
