const fs = require('fs');
const path = require('path');
const { ThermalPrinter, PrinterTypes } = require('../node-thermal-printer');

// A real world invoice (ported from the Olaii register) rendered with getHTML().
// No interface needed to preview. To also print it, pass an interface (e.g. 'tcp://192.168.0.99')
// and uncomment `await printer.execute()` at the bottom.

// ------------------------------ Hardcoded data ------------------------------
const settings = {
  printerType: 'EPSON',
  printCharacterWidth: 48,
  printSpecialCharacters: true,
  printerCharacterSet: 'SLOVENIA',
  printCompanyLogo: true,
  companyLogo: path.join(__dirname, '../assets/olaii-logo-black-small.png'),
  printBusinessUnit: true,
  printFullname: false,
  userTitle: 'WAITER',
  kiosk: false,
  codeType: 'QR', // 'QR' or anything else for the four code128 barcodes
  printerHasCutter: true,
  printAdditionalLines: 4,
  // registerDetails comes from the invoice's register (see below)
};

const texts = {
  invoice: 'Račun',
  bu: 'PE',
  date: 'Datum',
  waiter: 'Natakar',
  table: 'Miza',
  item: 'Izdelek',
  quantity: 'Kol',
  price: 'Cena',
  amount: 'Znesek',
  discount: 'Popust',
  paymentAmount: 'Za plačilo',
  paymentTypes: 'Način plačila',
  rate: 'Stopnja',
  vat: 'DDV',
  base: 'Osnova',
  total: 'Skupaj',
  vatId: 'ID za DDV',
  taxNumber: 'Davčna številka',
  noTax: 'DDV ni obračunan na podlagi 1. odstavka 94. člena ZDDV-1',
  cardNumber: 'Kartica',
  transactionNumber: 'Št. transakcije',
  newBalance: 'Novo stanje',
  zoi: 'ZOI',
  eor: 'EOR',
};

// Test invoice (only the fields the printout reads)
const invoice = {
  number: 'TEST',
  invoice_type: 'INVOICE',
  date_issued: '2016-04-19T08:58:14.000Z',
  fiscal_qr_code: 'TEST',
  total_with_tax: 1.5,
  total_discount_percentage: 0,
  company_tax_number: '10039856',
  company_vat_id: 'SI10039856',
  company_short_name: 'Demo d.o.o.',
  company_tax_payer: true,
  company_street: 'Dunajska cesta 120',
  company_city: 'Ljubljana',
  company_zip_code: '1000',
  business_unit_name: 'Main business unit',
  business_unit_street: 'Dunajska cesta 110',
  business_unit_city: 'Ljubljana',
  business_unit_zip_code: '1000',
  partner: null,
  intro_text: null,
  outro_text: null,
  restaurant_table_name: null,
  olaii_transaction_number: '00000000000000000000000000000000',
  olaii_card_number: 'DEM000000000',
  tenant_uuid: '12345678901234567890123456789012',
  fiscal_uuid: '12345678-1234-1234-1234-12345678901',
  register: {
    group: {
      intro_invoice_text: ' ',
      outro_invoice_text: ' ',
    },
  },
  cashier: { first_name: 'Demo', last_name: 'Demko' },
  currency: { iso_code: 'EUR' },
  document_items: [
    {
      item_name: 'Test',
      comment: '',
      price_with_tax: 1.5,
      quantity: 1,
      discount_percentage: 0,
      total_price_with_tax: 1.5,
      real_total_price_without_tax: 1.23,
      real_total_price_with_tax: 1.5,
      tax_rate: { name: '22.0%', value: 0.22 },
    },
  ],
  payments: [
    { amount: 1.5, payment_type: { name: 'Cash' } },
  ],
  extra_data: {
    olaii_cashless: {
      formattedCounters: { 'Kozarčki': 2, 'Smeti': 2 },
    },
  },
};

// ------------------------------ Helpers (from the register's common.js) ------------------------------
const common = {
  currency: (amount, inv) => {
    // Replace unicode minus with ascii minus, printers can't print it
    let formatted = Number(Number(amount).toFixed(2))
      .toLocaleString('sl-SI', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace('−', '-');
    if (inv) formatted += ' ' + inv.currency.iso_code;
    return formatted;
  },

  number: value => Number(value).toLocaleString('sl-SI').replace('−', '-'),

  percentage: amount => Number((amount * 100).toFixed(2))
    .toLocaleString('sl-SI', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace('−', '-') + '%',

  // The register calculates these before printing: totals per tax rate and their sum.
  getTaxRates: items => {
    const rates = {};
    for (const item of items) {
      const name = item.tax_rate.name;
      const rate = rates[name] || (rates[name] = { taxRateNamePercentage: name, baseSum: 0, realTotalSum: 0 });
      rate.baseSum += item.real_total_price_without_tax;
      rate.realTotalSum += item.real_total_price_with_tax;
    }
    const taxRates = Object.values(rates).map(rate => ({ ...rate, tax: rate.realTotalSum - rate.baseSum }));
    const sum = key => taxRates.reduce((total, rate) => total + rate[key], 0);
    return { taxRates, taxRatesSum: { baseSum: sum('baseSum'), tax: sum('tax'), realTotalSum: sum('realTotalSum') } };
  },

  formatDate: iso => {
    const date = new Date(iso);
    const pad = n => String(n).padStart(2, '0');
    return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  },

  hideCardNumber: number => number.substring(0, 3) + ' *** *** ' + number.slice(-3),

  getTableWidths: (printer, items) => {
    const widths = {
      name: texts.item.length,
      quantity: (' ' + texts.quantity).length,
      price: (' ' + texts.price).length,
      sum: (' ' + texts.amount).length,
    };

    for (const item of items) {
      if (common.number(item.quantity).length > widths.quantity) widths.quantity = common.number(item.quantity).length + 1;
      if (common.currency(item.price_with_tax).length > widths.price) widths.price = common.currency(item.price_with_tax).length + 1;
      if (common.currency(item.total_price_with_tax).length > widths.sum) {
        widths.sum = common.currency(item.total_price_with_tax).length + 1;
      }
      widths.name = printer.getWidth() - widths.quantity - widths.price - widths.sum;
    }

    widths.name /= printer.getWidth();
    widths.quantity /= printer.getWidth();
    widths.price /= printer.getWidth();
    widths.sum /= printer.getWidth();
    return widths;
  },

  pagerNumber: (printer, document) => {
    if (!document.extra_data || !document.extra_data.pager_number) return;
    printer.newLine();
    printer.alignCenter();
    printer.bold(true);
    printer.invert(true);
    printer.setTextQuadArea();
    printer.println(' #' + document.extra_data.pager_number + ' ');
    printer.setTextNormal();
    printer.invert(false);
    printer.bold(false);
    printer.alignLeft();
    printer.newLine();
  },

  footer: printer => {
    printer.drawLine();
    printer.bold(true);
    printer.alignCenter();
    printer.println('blagajna.olaii.com');
    printer.alignLeft();
    printer.bold(false);
  },

  complete: (printer, config) => {
    // Add cut or space at the end
    if (config.printerHasCutter) {
      printer.cut();
    } else {
      for (let i = 0; i < config.printAdditionalLines; i++) printer.newLine();
    }

    // Open cash drawer
    printer.openCashDrawer();
  },
};

// ------------------------------ Invoice ------------------------------
async function createInvoice (printer) {
  // --------------------------------------- Add company logo ---------------------------------------
  if (settings.printCompanyLogo && settings.companyLogo && settings.companyLogo != '') {
    printer.alignCenter();
    await printer.printImage(settings.companyLogo);
    printer.newLine();
    printer.alignLeft();
    printer.newLine();
  }

  // ------------------------------ HEADER ------------------------------
  if (!settings.kiosk) printer.alignCenter();
  printer.println(invoice.company_short_name);
  printer.println(invoice.company_street + ', ' + invoice.company_zip_code + ' ' + invoice.company_city);
  if (invoice.company_tax_payer) printer.println(texts.vatId + ': ' + invoice.company_vat_id);
  else printer.println(texts.taxNumber + ': ' + invoice.company_tax_number);
  printer.println(texts.bu + ': ' + invoice.business_unit_name);
  if (settings.printBusinessUnit) {
    printer.println(invoice.business_unit_street + ', ' + invoice.business_unit_zip_code + ' ' + invoice.business_unit_city);
  }
  if (!settings.kiosk) printer.newLine();
  printer.alignLeft();

  // ------------------------------ SUB HEADER ------------------------------
  printer.println(texts.invoice + ': ' + invoice.number);
  printer.println(texts.date + ': ' + common.formatDate(invoice.date_issued));

  if (!settings.kiosk) {
    printer.print(texts.waiter + ': ');
    if (settings.printFullname) printer.print(invoice.cashier.first_name + ' ' + invoice.cashier.last_name);
    else printer.print(invoice.cashier.first_name);

    if (invoice.restaurant_table_name) printer.print('   ' + texts.table + ': ' + invoice.restaurant_table_name);
    printer.newLine();
    printer.newLine();
  }

  // ------------------------------ PARTNER ------------------------------
  if (invoice.partner) {
    printer.bold(true);
    printer.println(invoice.partner.name);
    printer.bold(false);
    if (invoice.partner.street) {
      printer.println(invoice.partner.street + ', ' + invoice.partner.zip_code + ' ' + invoice.partner.city);
    }
    if (invoice.partner.vat_id) printer.println(texts.vatId + ': ' + invoice.partner.vat_id);
    printer.newLine();
  }

  // ------------------------------ INTRO TEXT ------------------------------
  if (invoice.register.group.intro_invoice_text) {
    printer.bold(true);
    printer.alignCenter();
    printer.println(invoice.register.group.intro_invoice_text);
    printer.newLine();
    printer.alignLeft();
    printer.bold(false);
  }

  // ------------------------------ ITEMS ------------------------------
  const widths = common.getTableWidths(printer, invoice.document_items);
  printer.tableCustom([
    { text: texts.item, align: 'LEFT', width: widths.name },
    { text: texts.quantity, align: 'LEFT', width: widths.quantity },
    { text: texts.price, align: 'RIGHT', width: widths.price },
    { text: texts.amount, align: 'RIGHT', width: widths.sum },
  ]);
  printer.drawLine();

  for (const item of invoice.document_items) {
    printer.tableCustom([
      { text: item.item_name, align: 'LEFT', width: widths.name },
      { text: common.number(item.quantity), align: 'LEFT', width: widths.quantity },
      { text: common.currency(item.price_with_tax), align: 'RIGHT', width: widths.price },
      { text: common.currency(item.total_price_with_tax), align: 'RIGHT', width: widths.sum },
    ]);

    if (item.discount_percentage) printer.println(texts.discount + ': ' + common.percentage(item.discount_percentage));
    if (item.comment) printer.println(item.comment);
  }

  printer.drawLine();

  if (invoice.total_discount_percentage > 0) {
    printer.leftRight(texts.discount, common.percentage(invoice.total_discount_percentage));
  }

  const left = texts.paymentAmount + ' (' + invoice.currency.iso_code + ')';
  const right = common.currency(invoice.total_with_tax);

  printer.print(left);
  const width = printer.getWidth() - left.toString().length - right.toString().length * 2;
  for (let i = 0; i < width; i++) {
    printer.print(Buffer.from(' '));
  }
  printer.setTextQuadArea();
  printer.print(right);
  printer.setTextNormal();

  printer.newLine();
  if (settings.printerType == 'EPSON') printer.newLine();

  // ------------------------------ PAYMENT TYPES ------------------------------
  if (invoice.payments && invoice.payments.length > 0) {
    printer.println(texts.paymentTypes + ':');

    for (const payment of invoice.payments) {
      printer.leftRight(payment.payment_type.name, common.currency(payment.amount));
    }

    printer.newLine();
  }

  // ------------------------------ TAXES ------------------------------
  if (invoice.company_tax_payer) {
    invoice.taxRates = common.getTaxRates(invoice.document_items);
    printer.tableCustom([
      { text: texts.rate, align: 'LEFT', width: 0.25 },
      { text: texts.base, align: 'RIGHT', width: 0.25 },
      { text: texts.vat, align: 'RIGHT', width: 0.25 },
      { text: texts.total, align: 'RIGHT', width: 0.25 },
    ]);

    for (const taxRate of invoice.taxRates.taxRates) {
      printer.tableCustom([
        { text: taxRate.taxRateNamePercentage, align: 'LEFT', width: 0.25 },
        { text: common.currency(taxRate.baseSum), align: 'RIGHT', width: 0.25 },
        { text: common.currency(taxRate.tax), align: 'RIGHT', width: 0.25 },
        { text: common.currency(taxRate.realTotalSum), align: 'RIGHT', width: 0.25 },
      ]);
    }

    if (invoice.taxRates.taxRates.length > 1) {
      printer.tableCustom([
        { text: ' ', align: 'LEFT', width: 0.25 },
        { text: common.currency(invoice.taxRates.taxRatesSum.baseSum), align: 'RIGHT', width: 0.25 },
        { text: common.currency(invoice.taxRates.taxRatesSum.tax), align: 'RIGHT', width: 0.25 },
        { text: common.currency(invoice.taxRates.taxRatesSum.realTotalSum), align: 'RIGHT', width: 0.25 },
      ]);
    }
  } else {
    printer.print(texts.noTax);
    printer.newLine();
  }

  // ------------------------------ OUTRO TEXT ------------------------------
  if (invoice.register.group.outro_invoice_text) {
    printer.bold(true);
    printer.alignCenter();
    printer.newLine();
    printer.println(invoice.register.group.outro_invoice_text);
    printer.alignLeft();
    printer.bold(false);
  }

  // ------------------------------ FISC ------------------------------
  if (invoice.tenant_uuid) {
    printer.newLine();
    const code = invoice.fiscal_qr_code;
    printer.alignCenter();

    if (settings.codeType == 'QR') {
      printer.printQR(code, {
        model: 2,
        cellSize: 5,
        correction: 'M',
      });
    } else {
      const codes = code.match(new RegExp('.{1,' + (code.length / 4) + '}', 'g'));
      const code128Settings = {
        height: 50,
        text: 1,
      };
      printer.code128('441' + codes[0], code128Settings);
      printer.code128('442' + codes[1], code128Settings);
      printer.code128('443' + codes[2], code128Settings);
      printer.code128('444' + codes[3], code128Settings);
    }

    if (settings.printerType == 'EPSON') printer.newLine();
    printer.println(texts.zoi + ':' + (settings.kiosk ? '' : ' ') + invoice.tenant_uuid);
    if (invoice.fiscal_uuid) printer.println(texts.eor + ':' + (settings.kiosk ? '' : ' ') + invoice.fiscal_uuid);
  }

  printer.alignLeft();

  // ------------------------------ Olaii ------------------------------
  if (invoice.olaii_card_number) {
    printer.drawLine();
    printer.println(texts.cardNumber + ':');
    printer.bold(true);
    printer.println(common.hideCardNumber(invoice.olaii_card_number));
    printer.bold(false);
  }

  if (invoice.olaii_transaction_number) {
    printer.println(texts.transactionNumber + ':');
    printer.bold(true);
    printer.println(invoice.olaii_transaction_number);
    printer.bold(false);
  }

  if (invoice.newBalance) {
    printer.println(texts.newBalance + ':');
    printer.bold(true);
    printer.println(common.currency(invoice.newBalance, invoice));
    printer.bold(false);
  }

  // ------------------------------ Cashless integration ------------------------------
  const cashless = invoice.extra_data && invoice.extra_data.olaii_cashless;
  if (cashless && cashless.formattedCounters) {
    Object.keys(cashless.formattedCounters).forEach(key => {
      printer.print(key + ': ');
      printer.bold(true);
      printer.println(String(cashless.formattedCounters[key]));
      printer.bold(false);
    });
  }

  // ------------------------------ Pager number ------------------------------
  common.pagerNumber(printer, invoice);

  // ------------------------------ Footer ------------------------------
  if (!settings.kiosk) common.footer(printer);

  // ------------------------------ Complete ------------------------------
  common.complete(printer, settings);
}

async function example () {
  const printer = new ThermalPrinter({
    type: PrinterTypes.EPSON,
    interface: process.argv[2],
    width: settings.printCharacterWidth,
    removeSpecialCharacters: !settings.printSpecialCharacters,
    characterSet: settings.printerCharacterSet,
    generateHtml: true,
  });

  printer.clear();
  printer.setTextNormal();

  await createInvoice(printer);

  const file = path.join(__dirname, 'html-preview.html');
  fs.writeFileSync(file, printer.getHTML());
  console.log('Preview written to', file);

  if (process.argv[2]) {
    await printer.execute(); // print it for real
  }
}

example().catch(console.error);
