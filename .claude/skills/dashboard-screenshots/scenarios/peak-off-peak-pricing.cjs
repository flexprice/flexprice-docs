// The dashboard steps of cookbooks/billing-recipes/peak-off-peak-pricing: two features on one event,
// a price for each, a subscription, one counted event and the invoice. The quantities and amounts
// are the ones in the recipe's table.
// Produces off-peak-feature, usage-charge, plan-charges, sync-menu, new-subscription, event-trace and invoice.
const PEAK = 'event.hour >= 14 && event.hour < 22';
const OFF_PEAK = `!(${PEAK})`;

module.exports = {
	// The dashboard shows times on the reader's clock; the recipe's times are in UTC.
	timezone: 'UTC',

	routes: ({ listResponse, example }) => {
		const saved = { status: 'published', environment_id: example.environmentId, tenant_id: example.tenantId, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', created_by: example.userId, updated_by: example.userId };
		const feature = (key, name, expression) => ({
			...saved,
			id: `feat_docs_${key}`,
			name,
			description: '',
			lookup_key: `image-renders-${key}`,
			type: 'metered',
			metadata: {},
			unit_singular: 'image',
			unit_plural: 'images',
			meter_id: `meter_docs_${key}`,
			meter: { ...saved, id: `meter_docs_${key}`, name, event_name: 'image_render', aggregation: { type: 'SUM', field: 'images' }, filters: [], filter_expression: expression, reset_usage: 'BILLING_PERIOD' },
		});
		const peak = feature('peak', 'Image Renders (Peak)', PEAK);
		const offPeak = feature('off_peak', 'Image Renders (Off-Peak)', OFF_PEAK);
		const features = [peak, offPeak];

		const plan = { ...saved, id: 'plan_docs_images', name: 'Image API', description: '', lookup_key: 'image-api', metadata: {} };
		const price = (key, charged, amount) => ({
			...saved,
			id: `price_docs_${key}`,
			type: 'USAGE',
			billing_model: 'FLAT_FEE',
			amount,
			display_amount: '$' + amount,
			currency: 'usd',
			billing_period: 'MONTHLY',
			billing_period_count: 1,
			billing_cadence: 'RECURRING',
			invoice_cadence: 'ARREAR',
			meter_id: charged.meter_id,
			meter: charged.meter,
			entity_type: 'PLAN',
			entity_id: plan.id,
			price_unit_type: 'FIAT',
			display_name: charged.name,
			start_date: '2026-12-01T00:00:00Z',
		});
		const peakPrice = price('peak', peak, '0.04');
		const offPeakPrice = price('off_peak', offPeak, '0.02');

		const customer = { ...saved, id: 'cust_docs_studio', external_id: 'customer_123', name: 'Example Studio', email: 'billing@example.com', metadata: {} };
		const event = (id, timestamp, images) => ({ id, event_name: 'image_render', external_customer_id: customer.external_id, customer_id: customer.id, source: 'api', timestamp, ingested_at: timestamp, properties: { images } });
		const atPeakStart = event('evt_docs_2', '2026-12-07T14:00:00Z', 20);
		const events = [
			event('evt_docs_4', '2026-12-07T22:00:00Z', 40),
			event('evt_docs_3', '2026-12-07T21:59:59Z', 35),
			atPeakStart,
			event('evt_docs_1', '2026-12-07T13:59:59Z', 10),
		];
		const trace = {
			status: 'processed',
			event: atPeakStart,
			events: [atPeakStart],
			processed_events: [{ customer_id: customer.id, subscription_id: 'subs_docs_images', sub_line_item_id: 'subs_line_docs_peak', price_id: peakPrice.id, meter_id: peak.meter_id, feature_id: peak.id, qty_total: '20', processed_at: '2026-12-07T14:00:02Z' }],
			debug_tracker: {
				customer_lookup: { status: 'found', customer },
				meter_matching: { status: 'found', matched_meters: [{ meter_id: peak.meter_id, event_name: 'image_render', meter: peak.meter }] },
				price_lookup: { status: 'found', matched_prices: [{ price_id: peakPrice.id, meter_id: peak.meter_id, status: 'published', price: peakPrice }] },
				subscription_line_item_lookup: { status: 'found', matched_line_items: [{ sub_line_item_id: 'subs_line_docs_peak', subscription_id: 'subs_docs_images', price_id: peakPrice.id, is_active_for_event: true, timestamp_within_range: true }] },
				attributed_to_customer: { status: 'attributed', meter_usage: { meter_id: peak.meter_id, external_customer_id: customer.external_id, qty_total: '20' } },
				failure_point: null,
			},
		};

		const period = { period_start: '2026-12-01T00:00:00Z', period_end: '2027-01-01T00:00:00Z' };
		const noCredits = { prepaid_credits_applied: '0', line_item_discount: '0', invoice_level_discount: '0' };
		const invoiceLine = (key, billed, billedPrice, quantity, amount) => ({
			...saved,
			...period,
			...noCredits,
			id: `inv_line_docs_${key}`,
			invoice_id: 'inv_docs_images',
			customer_id: customer.id,
			subscription_id: 'subs_docs_images',
			entity_type: 'plan',
			entity_id: plan.id,
			plan_display_name: plan.name,
			price_id: billedPrice.id,
			price_type: 'USAGE',
			meter_id: billed.meter_id,
			meter_display_name: billed.name,
			display_name: billed.name,
			quantity,
			amount,
			currency: 'usd',
			metadata: {},
		});
		const invoice = {
			...saved,
			...period,
			id: 'inv_docs_images',
			customer_id: customer.id,
			customer,
			subscription_id: 'subs_docs_images',
			invoice_type: 'SUBSCRIPTION',
			invoice_status: 'FINALIZED',
			payment_status: 'PENDING',
			currency: 'usd',
			amount_due: '3.2',
			amount_paid: '0',
			amount_remaining: '3.2',
			subtotal: '3.2',
			total: '3.2',
			total_discount: '0',
			total_tax: '0',
			adjustment_amount: '0',
			refunded_amount: '0',
			total_prepaid_credits_applied: '0',
			invoice_number: 'INV-202701-00001',
			billing_period: 'MONTHLY',
			billing_reason: 'SUBSCRIPTION_CYCLE',
			issue_date: '2027-01-01T00:00:00Z',
			finalized_at: '2027-01-01T00:00:00Z',
			due_date: '2027-01-31T00:00:00Z',
			metadata: {},
			version: 1,
			line_items: [invoiceLine('peak', peak, peakPrice, '55', '2.2'), invoiceLine('off_peak', offPeak, offPeakPrice, '50', '1')],
		};

		return [
			{ method: 'POST', path: '/features/search', respond: () => listResponse(features) },
			{ method: 'POST', path: '/plans/search', respond: () => listResponse([plan]) },
			{ path: `/plans/${plan.id}`, respond: () => plan },
			{ method: 'POST', path: '/prices/search', respond: () => listResponse([peakPrice, offPeakPrice]) },
			{ method: 'POST', path: '/customers/search', respond: () => listResponse([customer]) },
			{ path: `/customers/${customer.id}`, respond: () => customer },
			{ method: 'POST', path: '/events/query', respond: () => ({ events, total_count: events.length, has_more: false, offset: 0 }) },
			{ path: '/events/lookup', respond: () => trace },
			{ path: `/invoices/${invoice.id}`, respond: () => invoice },
		];
	},

	async run({ goto, page, drawer, field, choose, shot }) {
		const card = (title) => page.locator('section', { has: page.getByRole('heading', { name: title, exact: true }) });
		const form = page.locator('form');

		await goto('/features/new');
		await field(page, 'Name').waitFor();
		await field(page, 'Name').fill('Image Renders (Off-Peak)');
		await page.getByRole('radio', { name: /Metered/ }).check();
		await field(page, 'Event name').fill('image_render');
		await choose(page, 'Aggregation', 'Sum');
		await field(page, 'Event field').fill('images');
		await page.getByRole('button', { name: 'Add expression' }).click();
		await page.getByRole('textbox', { name: 'Filter expression' }).fill(OFF_PEAK);
		await page.getByRole('button', { name: 'Insert event.property("images")' }).waitFor();
		await shot('off-peak-feature', { fitTo: form, cropTo: [card('Event'), card('Aggregation')] });

		await goto('/plans/plan_docs_images');
		await page.getByText('Image Renders (Peak)').first().waitFor();
		const charges = page.getByRole('region', { name: 'Charges', exact: true });
		// The narrowest window that still shows the price column, so the text stays readable in the docs.
		await page.setViewportSize({ width: 950, height: 940 });
		await shot('plan-charges', { cropTo: charges });
		await page.setViewportSize({ width: 640, height: 940 });
		await page.getByRole('button', { name: 'More actions' }).click();
		await page.getByRole('menuitem', { name: 'Sync to subscriptions' }).waitFor();
		await shot('sync-menu', { cropTo: [page.getByRole('heading', { name: 'Image API', level: 1 }), charges, page.getByRole('menu')] });
		await page.keyboard.press('Escape');
		await page.setViewportSize({ width: 1470, height: 940 });

		await page.getByRole('button', { name: 'Add charge' }).click();
		await drawer().getByRole('radio', { name: /Usage/ }).check();
		await drawer().getByRole('button', { name: 'Continue' }).click();
		await drawer().getByRole('combobox', { name: 'Metered feature' }).click();
		await page.getByRole('option', { name: 'Image Renders (Off-Peak)' }).waitFor();
		await shot('usage-charge', { cropTo: page.getByRole('dialog'), padding: 0 });

		await goto('/subscriptions/new');
		await page.getByRole('combobox', { name: 'Customer' }).click();
		await page.getByRole('option', { name: /Example Studio/ }).click();
		await page.getByRole('combobox', { name: 'Plan', exact: true }).click();
		await page.getByRole('option', { name: 'Image API' }).click();
		await page.getByRole('combobox', { name: 'Currency' }).waitFor();
		await shot('new-subscription', { fitTo: form, cropTo: [card('Customer'), card('Plan')] });

		await goto('/events');
		await page.getByText('evt_docs_2', { exact: true }).click();
		const usage = drawer().getByRole('article', { name: 'Processed usage 1' });
		await usage.getByText('Image Renders (Peak)').waitFor();
		await shot('event-trace', { cropTo: [drawer().getByRole('heading', { name: 'image_render' }), usage], padding: 14 });

		await goto('/invoices/inv_docs_images');
		await page.getByText('Image Renders (Peak)').first().waitFor();
		await shot('invoice', { fitTo: page.getByRole('article'), cropTo: page.getByRole('article'), padding: 12 });
	},
};
