import { clearWorkspaceToken } from './firebase';
import { buildGoogleMapsDirectionsUrl, formatCurrency, formatDateShort } from './format';
import type { Expense, Order, Product } from '../types';

export interface SpreadsheetInfo {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  sheetTitles: string[];
}

export interface DriveFileItem {
  id: string;
  name: string;
  thumbnailLink?: string;
  webViewLink?: string;
  modifiedTime?: string;
}

async function googleFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });

  if (!res.ok) {
    let detail = '';
    try {
      const errJson = await res.json();
      detail = errJson?.error?.message || JSON.stringify(errJson);
    } catch {
      detail = await res.text();
    }
    if (res.status === 401) {
      clearWorkspaceToken();
      throw new Error(
        'Tu sesión de Google expiró. Pulsa «Conectar Google Workspace» para volver a autorizar.'
      );
    }
    if (
      res.status === 403 &&
      (detail.toLowerCase().includes('insufficient') ||
        detail.toLowerCase().includes('scope'))
    ) {
      clearWorkspaceToken();
      throw new Error(
        'Faltan permisos de Google Drive/Workspace en tu sesión. Pulsa «Conectar Google Workspace» y marca la casilla «Seleccionar todo» (todas las casillas) en la ventana de Google.'
      );
    }
    throw new Error(`Error de Google Workspace (${res.status}): ${detail}`);
  }

  return (await res.json()) as T;
}

export async function getSpreadsheetInfo(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetInfo> {
  const data = await googleFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties?: { title?: string };
    sheets?: { properties?: { title?: string } }[];
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties.title`,
    accessToken
  );

  return {
    spreadsheetId: data.spreadsheetId,
    spreadsheetTitle: data.properties?.title || 'Hoja de Ventas',
    spreadsheetUrl:
      data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}`,
    sheetTitles: (data.sheets || [])
      .map((s) => s.properties?.title)
      .filter((t): t is string => Boolean(t)),
  };
}

export async function createSalesSpreadsheet(
  accessToken: string,
  title = 'Lirios Fragancia & Accesorios - Ventas y Contabilidad'
): Promise<SpreadsheetInfo> {
  const created = await googleFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties?: { title?: string };
    sheets?: { properties?: { title?: string } }[];
  }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      properties: { title },
      sheets: [
        { properties: { title: 'Ventas Cerradas' } },
        { properties: { title: 'Inventario' } },
        { properties: { title: 'Gastos y Contabilidad' } },
      ],
    }),
  });

  const spreadsheetId = created.spreadsheetId;

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          {
            range: "'Ventas Cerradas'!A1:N1",
            values: [
              [
                'Fecha Cierre',
                'Código Pedido',
                'Canal',
                'Cliente',
                'Teléfono WhatsApp',
                'Productos',
                'Subtotal',
                'Descuento',
                'Envío',
                'Total Venta',
                'Costo Mercancía',
                'Ganancia Neta',
                'Método de Pago',
                'Notas',
              ],
            ],
          },
          {
            range: "'Inventario'!A1:H1",
            values: [
              [
                'SKU',
                'Producto',
                'Categoría',
                'Valor al Público',
                'Valor Unitario (Compra)',
                'Diferencia / Ganancia',
                'Stock Actual',
                'Estado Catálogo',
              ],
            ],
          },
          {
            range: "'Gastos y Contabilidad'!A1:F1",
            values: [
              ['Fecha', 'Descripción', 'Categoría', 'Monto', 'Método de Pago', 'Origen'],
            ],
          },
        ],
      }),
    }
  );

  return {
    spreadsheetId,
    spreadsheetTitle: created.properties?.title || title,
    spreadsheetUrl: created.spreadsheetUrl,
    sheetTitles: ['Ventas Cerradas', 'Inventario', 'Gastos y Contabilidad'],
  };
}

function orderToSheetRow(order: Order): (string | number)[] {
  const productsSummary = order.items.map((i) => `${i.qty}x ${i.name}`).join(' | ');
  return [
    formatDateShort(order.closedAt || order.updatedAt || order.createdAt),
    order.orderCode,
    order.channel === 'catalogo' ? 'Catálogo Web' : 'WhatsApp Directo',
    order.customerName,
    order.customerPhone,
    productsSummary,
    order.subtotal,
    order.discount,
    order.shippingCost,
    order.total,
    order.totalCost,
    order.netProfit,
    order.paymentMethod,
    order.notes || '',
  ];
}

export async function appendSaleToSheet(
  accessToken: string,
  spreadsheetId: string,
  order: Order
): Promise<void> {
  const info = await getSpreadsheetInfo(accessToken, spreadsheetId);
  const targetTab = info.sheetTitles.includes('Ventas Cerradas')
    ? 'Ventas Cerradas'
    : info.sheetTitles[0];

  if (!targetTab) {
    throw new Error('La hoja de Google Sheets no tiene pestañas disponibles.');
  }

  const range = encodeURIComponent(`'${targetTab}'!A:N`);
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        values: [orderToSheetRow(order)],
      }),
    }
  );
}

export async function syncAllToSheets(params: {
  accessToken: string;
  spreadsheetId: string;
  unsyncedClosedOrders: Order[];
  products: Product[];
  expenses: Expense[];
}): Promise<{ syncedOrderIds: string[]; syncedExpenseIds: string[] }> {
  const { accessToken, spreadsheetId, unsyncedClosedOrders, products, expenses } = params;
  const info = await getSpreadsheetInfo(accessToken, spreadsheetId);

  const salesTab = info.sheetTitles.includes('Ventas Cerradas')
    ? 'Ventas Cerradas'
    : info.sheetTitles[0];

  if (unsyncedClosedOrders.length > 0 && salesTab) {
    const range = encodeURIComponent(`'${salesTab}'!A:N`);
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          values: unsyncedClosedOrders.map(orderToSheetRow),
        }),
      }
    );
  }

  if (info.sheetTitles.includes('Inventario')) {
    const clearRange = encodeURIComponent(`'Inventario'!A2:H500`);
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${clearRange}:clear`,
      accessToken,
      { method: 'POST' }
    );

    if (products.length > 0) {
      const rows = products.map((p) => [
        p.sku,
        p.name,
        p.category,
        p.price,
        p.cost,
        p.price - p.cost,
        p.stock,
        p.active ? 'Activo' : 'Pausado',
      ]);
      const updateRange = encodeURIComponent(`'Inventario'!A2:H${rows.length + 1}`);
      await googleFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${updateRange}?valueInputOption=USER_ENTERED`,
        accessToken,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ values: rows }),
        }
      );
    }
  }

  if (info.sheetTitles.includes('Gastos y Contabilidad')) {
    const clearRange = encodeURIComponent(`'Gastos y Contabilidad'!A2:F500`);
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${clearRange}:clear`,
      accessToken,
      { method: 'POST' }
    );

    if (expenses.length > 0) {
      const rows = expenses.map((e) => [
        e.date,
        e.description,
        e.category,
        e.amount,
        e.paymentMethod,
        'Registro Contable',
      ]);
      const updateRange = encodeURIComponent(`'Gastos y Contabilidad'!A2:F${rows.length + 1}`);
      await googleFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${updateRange}?valueInputOption=USER_ENTERED`,
        accessToken,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ values: rows }),
        }
      );
    }
  }

  return {
    syncedOrderIds: unsyncedClosedOrders.map((o) => o.id),
    syncedExpenseIds: expenses.filter((e) => !e.sheetsSynced).map((e) => e.id),
  };
}

export async function ensureDriveFolder(
  accessToken: string,
  folderName = 'Lirios Fragancia & Accesorios - Fotos Catálogo'
): Promise<{ id: string; name: string }> {
  const query = encodeURIComponent(
    `name='${folderName.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const existing = await googleFetch<{ files?: { id: string; name: string }[] }>(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&pageSize=5`,
    accessToken
  );

  if (existing.files && existing.files.length > 0) {
    return existing.files[0];
  }

  return await googleFetch<{ id: string; name: string }>(
    'https://www.googleapis.com/drive/v3/files?fields=id,name',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
}

export async function uploadImageToDrive(
  accessToken: string,
  file: File,
  folderId?: string
): Promise<{ fileId: string; imageUrl: string; name: string }> {
  const metadata: Record<string, unknown> = {
    name: file.name || `producto-${Date.now()}.jpg`,
    mimeType: file.type && file.type.startsWith('image/') ? file.type : 'image/jpeg',
  };
  if (folderId) {
    metadata.parents = [folderId];
  }

  const boundary = `lirios_drive_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const delimiter = `--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;
  const contentType =
    file.type && file.type.startsWith('image/') ? file.type : 'image/jpeg';
  const fileBuffer = await file.arrayBuffer();

  const multipartBody = new Blob(
    [
      delimiter,
      'Content-Type: application/json; charset=UTF-8\r\n\r\n',
      JSON.stringify(metadata),
      '\r\n',
      delimiter,
      `Content-Type: ${contentType}\r\n\r\n`,
      fileBuffer,
      closeDelimiter,
    ],
    { type: `multipart/related; boundary=${boundary}` }
  );

  const uploaded = await googleFetch<{ id: string; name: string; thumbnailLink?: string }>(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,thumbnailLink',
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );

  // Make image publicly readable so customers in the public catalog can load it
  const permRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(uploaded.id)}/permissions`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
    }
  );

  if (!permRes.ok) {
    console.warn('No se pudo activar permiso público en Drive:', permRes.status);
  }

  return {
    fileId: uploaded.id,
    imageUrl: `https://drive.google.com/thumbnail?id=${uploaded.id}&sz=w1000`,
    name: uploaded.name,
  };
}

export async function listDriveImages(accessToken: string): Promise<DriveFileItem[]> {
  const query = encodeURIComponent("mimeType contains 'image/' and trashed=false");
  const data = await googleFetch<{ files?: DriveFileItem[] }>(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,thumbnailLink,webViewLink,modifiedTime)&orderBy=modifiedTime desc&pageSize=24`,
    accessToken
  );
  return data.files || [];
}

export async function listDriveSpreadsheets(accessToken: string): Promise<DriveFileItem[]> {
  const query = encodeURIComponent(
    "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false"
  );
  const data = await googleFetch<{ files?: DriveFileItem[] }>(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,webViewLink,modifiedTime)&orderBy=modifiedTime desc&pageSize=20`,
    accessToken
  );
  return data.files || [];
}

function base64UrlEncodeUtf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeMimeSubject(subject: string): string {
  const bytes = new TextEncoder().encode(subject);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

export async function sendGmailReceipt(params: {
  accessToken: string;
  toEmail: string;
  storeName: string;
  order: Order;
  currency: string;
}): Promise<void> {
  const { accessToken, toEmail, storeName, order, currency } = params;
  const itemsRows = order.items
    .map(
      (i) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #e7e5e4;">${i.qty} × ${i.name}</td><td style="padding:8px 0;border-bottom:1px solid #e7e5e4;text-align:right;">${formatCurrency(i.unitPrice * i.qty, currency)}</td></tr>`
    )
    .join('');

  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#1c1917;background:#faf8f5;padding:28px;border:1px solid #e7e5e4;">
      <h2 style="margin:0 0 6px;font-weight:600;">${storeName}</h2>
      <p style="margin:0 0 20px;color:#57534e;font-size:14px;">Comprobante de compra · Pedido ${order.orderCode}</p>
      <p style="font-size:14px;">Hola <strong>${order.customerName}</strong>,</p>
      <p style="font-size:14px;color:#44403c;">Confirmamos el cierre exitoso de tu compra y el registro de tu pago (${order.paymentMethod}).</p>
      <table style="width:100%;border-collapse:collapse;margin:18px 0;font-size:14px;">
        ${itemsRows}
        ${order.discount > 0 ? `<tr><td style="padding:8px 0;color:#57534e;">Descuento</td><td style="padding:8px 0;text-align:right;">-${formatCurrency(order.discount, currency)}</td></tr>` : ''}
        ${order.shippingCost > 0 ? `<tr><td style="padding:8px 0;color:#57534e;">Envío</td><td style="padding:8px 0;text-align:right;">${formatCurrency(order.shippingCost, currency)}</td></tr>` : ''}
        <tr><td style="padding:12px 0;font-weight:700;">Total pagado</td><td style="padding:12px 0;text-align:right;font-weight:700;">${formatCurrency(order.total, currency)}</td></tr>
      </table>
      <p style="font-size:12px;color:#78716c;margin-top:24px;">Gracias por elegir ${storeName}.</p>
    </div>
  `;

  const rawMessage = [
    `To: ${toEmail}`,
    `Subject: ${encodeMimeSubject(`${storeName} — Comprobante de compra ${order.orderCode}`)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    '',
    htmlBody,
  ].join('\r\n');

  await googleFetch(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        raw: base64UrlEncodeUtf8(rawMessage),
      }),
    }
  );
}

export async function sendOwnerOrderAlertEmail(params: {
  accessToken: string;
  ownerEmail: string;
  storeName: string;
  order: Order;
  currency: string;
  panelUrl: string;
}): Promise<void> {
  const { accessToken, ownerEmail, storeName, order, currency, panelUrl } = params;
  const channelLabel =
    order.paymentChannel === 'pse'
      ? 'Compra en página vía PSE (Por verificar)'
      : order.paymentChannel === 'bre_b'
        ? 'Compra en página vía Bre-B (Por verificar)'
        : 'Pedido desde Catálogo / WhatsApp';

  const itemsRows = order.items
    .map(
      (i) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #e7e5e4;">${i.qty} × ${i.name}</td><td style="padding:8px 0;border-bottom:1px solid #e7e5e4;text-align:right;">${formatCurrency(i.unitPrice * i.qty, currency)}</td></tr>`
    )
    .join('');

  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#1c1917;background:#fffdfd;padding:28px;border:1px solid #e7c2d1;border-radius:10px;">
      <p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#b5446e;text-transform:uppercase;letter-spacing:0.06em;">Nuevo Pedido de Lirios</p>
      <h2 style="margin:0 0 8px;font-weight:700;">${order.orderCode} · ${formatCurrency(order.total, currency)}</h2>
      <p style="margin:0 0 18px;color:#57534e;font-size:13px;">${channelLabel}</p>
      <div style="background:#fdf2f6;border:1px solid #e7c2d1;border-radius:8px;padding:14px;font-size:13px;line-height:1.5;margin-bottom:16px;">
        <p style="margin:0;"><strong>Cliente:</strong> ${order.customerName}</p>
        <p style="margin:4px 0 0;"><strong>WhatsApp:</strong> ${order.customerPhone}</p>
        ${
          order.customerAddress
            ? `<p style="margin:4px 0 0;"><strong>Entrega:</strong> <a href="${buildGoogleMapsDirectionsUrl(order.customerAddress)}" target="_blank" rel="noopener noreferrer" style="color:#b5446e;text-decoration:underline;">${order.customerAddress} (Ver recorrido en Google Maps)</a></p>`
            : ''
        }
        ${order.paymentReference ? `<p style="margin:4px 0 0;"><strong>Referencia de pago:</strong> ${order.paymentReference}</p>` : ''}
        ${order.notes ? `<p style="margin:4px 0 0;"><strong>Notas:</strong> ${order.notes}</p>` : ''}
      </div>
      <table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:13px;">
        ${itemsRows}
        <tr><td style="padding:8px 0;color:#57534e;">Domicilio / Envío</td><td style="padding:8px 0;text-align:right;">${order.shippingCost > 0 ? formatCurrency(order.shippingCost, currency) : 'Gratis / Por confirmar'}</td></tr>
        <tr><td style="padding:12px 0;font-weight:700;">Total pedido</td><td style="padding:12px 0;text-align:right;font-weight:700;">${formatCurrency(order.total, currency)}</td></tr>
      </table>
      <p style="margin:20px 0 0;">
        <a href="${panelUrl}" style="display:inline-block;padding:10px 18px;background:#b5446e;color:#ffffff;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600;">Abrir Panel de ${storeName} para verificar y cerrar</a>
      </p>
    </div>
  `;

  const rawMessage = [
    `To: ${ownerEmail}`,
    `Subject: ${encodeMimeSubject(`Nuevo pedido ${order.orderCode} (${formatCurrency(order.total, currency)}) — ${storeName}`)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    '',
    htmlBody,
  ].join('\r\n');

  await googleFetch(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        raw: base64UrlEncodeUtf8(rawMessage),
      }),
    }
  );
}

export async function sendInstallmentReminderEmail(params: {
  accessToken: string;
  toEmail: string;
  storeName: string;
  order: Order;
  currency: string;
  trackingUrl: string;
}): Promise<void> {
  const { accessToken, toEmail, storeName, order, currency, trackingUrl } = params;
  const dueDateLabel = order.nextInstallmentDate || 'Hoy';
  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#1c1917;background:#fffdfd;padding:28px;border:1px solid #e7c2d1;border-radius:10px;">
      <p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#b5446e;text-transform:uppercase;letter-spacing:0.06em;">Recordatorio de Cuota · 2 Contados</p>
      <h2 style="margin:0 0 10px;font-weight:700;">Hola ${order.customerName}</h2>
      <p style="font-size:14px;color:#44403c;line-height:1.6;">
        Te recordamos con cariño el saldo pendiente de tu pedido <strong>${order.orderCode}</strong> en <strong>${storeName}</strong>.
      </p>
      <div style="background:#fdf2f6;border:1px solid #e7c2d1;border-radius:8px;padding:14px;font-size:13px;line-height:1.6;margin:16px 0;">
        <p style="margin:0;"><strong>Total pedido:</strong> ${formatCurrency(order.total, currency)}</p>
        <p style="margin:4px 0 0;"><strong>Abonado hasta hoy:</strong> ${formatCurrency(order.paidAmount ?? 0, currency)}</p>
        <p style="margin:4px 0 0;color:#99345a;"><strong>Saldo pendiente:</strong> ${formatCurrency(order.balanceDue ?? 0, currency)}</p>
        <p style="margin:4px 0 0;"><strong>Fecha programada 2da cuota:</strong> ${dueDateLabel}</p>
      </div>
      <p style="font-size:13px;color:#57534e;">Puedes consultar el estado de tu pedido y fecha en nuestra página:</p>
      <p style="margin:16px 0 0;">
        <a href="${trackingUrl}" style="display:inline-block;padding:10px 18px;background:#b5446e;color:#ffffff;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600;">Ver mi pedido ${order.orderCode}</a>
      </p>
    </div>
  `;

  const rawMessage = [
    `To: ${toEmail}`,
    `Subject: ${encodeMimeSubject(`${storeName} — Recordatorio 2da cuota pedido ${order.orderCode}`)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    '',
    htmlBody,
  ].join('\r\n');

  await googleFetch(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        raw: base64UrlEncodeUtf8(rawMessage),
      }),
    }
  );
}

export async function sendCustomerOfferEmail(params: {
  accessToken: string;
  toEmail: string;
  customerName: string;
  storeName: string;
  offerTitle: string;
  offerMessage: string;
  storeUrl: string;
}): Promise<void> {
  const { accessToken, toEmail, customerName, storeName, offerTitle, offerMessage, storeUrl } = params;
  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#1c1917;background:#fffdfd;padding:28px;border:1px solid #e7c2d1;border-radius:10px;">
      <p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#b5446e;text-transform:uppercase;letter-spacing:0.06em;">Oferta Especial · ${storeName}</p>
      <h2 style="margin:0 0 10px;font-weight:700;">${offerTitle}</h2>
      <p style="font-size:14px;color:#44403c;">Hola <strong>${customerName}</strong>,</p>
      <p style="font-size:14px;color:#44403c;line-height:1.6;white-space:pre-line;">${offerMessage}</p>
      <p style="margin:20px 0 0;">
        <a href="${storeUrl}" style="display:inline-block;padding:10px 18px;background:#b5446e;color:#ffffff;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600;">Ver ofertas en el catálogo</a>
      </p>
      <p style="font-size:11px;color:#78716c;margin-top:20px;">Entregas de 1 a 6 días hábiles según tu ciudad o municipio.</p>
    </div>
  `;

  const rawMessage = [
    `To: ${toEmail}`,
    `Subject: ${encodeMimeSubject(`${offerTitle} — ${storeName}`)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    '',
    htmlBody,
  ].join('\r\n');

  await googleFetch(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        raw: base64UrlEncodeUtf8(rawMessage),
      }),
    }
  );
}
