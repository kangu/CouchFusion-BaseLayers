// Invoices for shop orders: one draft per order, lines from products of any category (books,
// course editions, trips) with their own VAT class and goods/service type, payment recorded on
// final invoices of paid orders.
import { it, expect, vi } from 'vitest';
import { createProductsInvoiceService } from '../../products/server/utils/products-invoices';
import { manualSmartBillPayload, orderInvoiceDocument, orderInvoiceId, smartBillPaymentType } from '../../products/server/utils/products-manual-invoice';
import { PaymentsError } from '../server/utils/payments-model';

const config = {
  enabled: true, mode: 'invoice' as 'draft' | 'invoice', email: 'api@example.invalid', token: 'fixture', companyVatCode: 'RO123',
  seriesName: 'TEST', taxName: 'Normala', taxPercentage: '21', measuringUnitName: 'serv',
  reducedTaxName: 'Redusa', reducedTaxPercentage: '11', goodsMeasuringUnitName: 'buc',
};
const address = { company: '', address1: 'Str. Exemplu 1', address2: '', city: 'Cluj-Napoca', state: 'Cluj', postcode: '400000', country: 'România', email: 'ana@example.invalid', phone: '0700000000' };
const order: any = {
  _id: 'order:00000001', type: 'order', number: 1, status: 'completed', currency: 'RON', paymentMethod: 'Direct bank transfer',
  billing: { firstName: 'Ana', lastName: 'Test', ...address }, shipping: { firstName: 'Ana', lastName: 'Test', ...address },
  customerNote: '', notes: [], shippingTotal: 15, createdAt: '2026-11-25T10:00:00.000Z', updatedAt: '2026-11-25T10:00:00.000Z',
  paidAt: '2026-11-25T11:00:00.000Z', completedAt: '2026-11-25T12:00:00.000Z',
  items: [
    { id: 'l1', productId: 'book', variationId: null, name: 'Ce ne facem cu atîția proști?', sku: '', quantity: 2, price: 65, stockReduced: 2 },
    { id: 'l2', productId: 'course', variationId: null, name: 'Curs de filosofie — Ediția 1', sku: 'CURS-1', quantity: 1, price: 450, stockReduced: 0 },
    { id: 'l3', productId: 'trip', variationId: null, name: 'Călătorie la Veneția', sku: 'TRIP-VE', quantity: 1, price: 2400, stockReduced: 0 },
  ],
};
const products = new Map([
  ['book', { taxClass: 'reduced-rate' as const, virtual: false }],
  ['course', { taxClass: '' as const, virtual: true }],
  ['trip', { taxClass: '' as const, virtual: true }],
]);

function setup() {
  const docs = new Map<string, any>(); let rev = 0;
  const store = {
    get: async <T>(id: string) => structuredClone(docs.get(id) ?? null) as T,
    save: async <T extends { _id: string; _rev?: string }>(d: T) => {
      if (d._rev !== docs.get(d._id)?._rev) throw new PaymentsError(409, 'Conflict');
      const next = { ...structuredClone(d), _rev: String(++rev) }; docs.set(d._id, next); return structuredClone(next);
    },
    invoiceQueue: async () => [...docs.values()].filter(d => d.invoice.state === 'queued'),
    invoiceList: async () => [...docs.values()],
  };
  const issue = vi.fn(async () => ({ documentId: 1, series: 'TEST', number: '0001', isDraft: false, documentUrl: '', documentViewUrl: '' }));
  return { service: createProductsInvoiceService({ store, config: () => config, issue }), issue, docs };
}

it('builds one invoice for a mixed order: books, a course and a trip, plus shipping', () => {
  const doc = orderInvoiceDocument(order, products, 'admin');
  expect(doc.id).toBe(orderInvoiceId(1));
  expect(doc.amountMinor).toBe(2 * 6500 + 45000 + 240000 + 1500);
  expect(doc.lines.map((l: any) => [l.name, l.taxClass, l.isService])).toEqual([
    ['Ce ne facem cu atîția proști?', 'reduced-rate', false],
    ['Curs de filosofie — Ediția 1', '', true],
    ['Călătorie la Veneția', '', true],
    ['Transport', '', true],
  ]);
  expect(doc.billing).toMatchObject({ postalCode: '400000', details: 'Str. Exemplu 1', country: 642 });
  expect(doc.payment).toEqual({ method: 'Direct bank transfer', paidAt: order.paidAt });
  expect(doc.source).toEqual({ kind: 'order', number: 1 });
  expect(doc.invoice.state).toBe('local-draft');
});

it('refuses orders without billing details and cancelled orders; unpaid orders carry no payment', () => {
  expect(() => orderInvoiceDocument({ ...order, billing: { ...order.billing, postcode: '' } }, products, 'a')).toThrow(/postalCode/);
  expect(() => orderInvoiceDocument({ ...order, status: 'cancelled' }, products, 'a')).toThrow();
  expect(orderInvoiceDocument({ ...order, status: 'pending', paidAt: null }, products, 'a').payment).toBeNull();
});

it('maps each line to its own VAT and unit, and records the payment on a final invoice', () => {
  const payload: any = manualSmartBillPayload(orderInvoiceDocument(order, products, 'a'), config, new Date('2026-11-25T12:00:00Z'));
  expect(payload.products.map((p: any) => [p.taxName, p.taxPercentage, p.isService, p.measuringUnitName])).toEqual([
    ['Redusa', 11, false, 'buc'], ['Normala', 21, true, 'serv'], ['Normala', 21, true, 'serv'], ['Normala', 21, true, 'serv'],
  ]);
  expect(payload.payment).toEqual({ value: 2995, type: 'Ordin plata', isCash: false });
  const draft: any = manualSmartBillPayload(orderInvoiceDocument(order, products, 'a'), { ...config, mode: 'draft' }, new Date());
  expect(draft.payment).toBeUndefined();
  expect(() => manualSmartBillPayload(orderInvoiceDocument(order, products, 'a'), { ...config, reducedTaxName: '' }, new Date())).toThrow(/reduced VAT/);
});

it('requires a domestic individual billing address before building an order invoice', () => {
  for (const billing of [{ country: '' }, { country: 'France' }, { company: 'Example SRL' }]) {
    expect(() => orderInvoiceDocument({ ...order, billing: { ...order.billing, ...billing } }, products, 'admin'))
      .toThrow(/billing/i);
  }
});

it('preserves the payment when editing a paid order draft', async () => {
  const { service } = setup();
  const draft = await service.orderInvoiceSave(orderInvoiceDocument(order, products, 'admin'));
  const changedLines = draft.lines.map((line: any) => ({ ...line, unitAmountMinor: line.unitAmountMinor + 100 }));
  await expect(service.manualSave({
    id: draft.id, key: draft.key, _rev: draft._rev, billing: draft.billing, lines: changedLines,
  }, 'admin')).rejects.toMatchObject({ statusCode: 422 });
  expect((await service.manualGet(draft.id)).amountMinor).toBe(draft.amountMinor);
});

it('accepts a retried manual draft saved before line tax fields were added', async () => {
  const { service, docs } = setup();
  const draft = { key: 'legacy-draft', billing: orderInvoiceDocument(order, products, 'admin').billing,
    lines: [{ name: 'Course', quantity: 1, unitAmountMinor: 12500 }] };
  const saved = await service.manualSave(draft, 'admin');
  docs.set(saved._id, { ...saved, lines: draft.lines });
  expect((await service.manualSave(draft, 'admin'))._rev).toBe(saved._rev);
});

it('maps order payment methods to SmartBill payment types', () => {
  expect(['Direct bank transfer', 'Transfer bancar', 'Cash on delivery', 'Ramburs', 'Card', 'Altă metodă'].map(smartBillPaymentType))
    .toEqual(['Ordin plata', 'Ordin plata', 'Ramburs', 'Ramburs', 'Card', 'Alta incasare']);
});

it('creates the order invoice once, keeps it linked when edited, and issues it with the payment date', async () => {
  const { service, issue } = setup();
  const first = await service.orderInvoiceSave(orderInvoiceDocument(order, products, 'a'));
  const again = await service.orderInvoiceSave(orderInvoiceDocument({ ...order, shippingTotal: 0 }, products, 'b'));
  expect(again._rev).toBe(first._rev);
  expect((await service.orderInvoiceGet(1))).toMatchObject({ source: 'order', orderNumber: 1, state: 'local-draft' });
  expect(await service.orderInvoiceGet(2)).toBeNull();
  const edited = await service.manualSave({ id: first.id, key: first.key, _rev: first._rev, billing: { ...first.billing, country: undefined }, lines: first.lines, notes: 'Comanda #1 · livrare rapidă' }, 'a');
  expect(edited.source).toEqual({ kind: 'order', number: 1 });
  expect(edited.payment).toEqual(first.payment);
  await service.manualSubmit(edited.id, { _rev: edited._rev, mode: 'invoice' });
  await service.drain();
  expect(issue).toHaveBeenCalledTimes(1);
  expect((issue.mock.calls[0] as any)[0]).toMatchObject({ paymentDate: '2026-11-25', payment: { type: 'Ordin plata' } });
});
