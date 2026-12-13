// Intentionally fictitious. One cart mutation separates three pairs of requests.
import { writeFileSync } from 'node:fs';

function entry(method, endpoint, data, requestBody) {
  const headers = [{ name: 'accept', value: 'application/json' }];
  const request = { url: 'https://shop.example/' + endpoint, method, headers };
  if (requestBody) request.postData = { mimeType: 'application/json', text: JSON.stringify(requestBody) };
  return { request, response: { status: 200, headers: [{ name: 'Content-Type', value: 'application/json' }],
    content: { mimeType: 'application/json', text: JSON.stringify(data) } } };
}

const rows = [
  entry('GET', 'stock', { units: 2 }), entry('GET', 'cart', { items: 0 }),
  entry('PATCH', 'reservation', { units: 0 }, { reserve: 0 }),
  entry('GET', 'stock', { units: 1 }), entry('GET', 'cart', { items: 1 }),
  entry('PATCH', 'reservation', { units: 1 }, { reserve: 1 })
];
for (const label of ['cart', 'cart-phased']) {
  if (label === 'cart-phased') rows.forEach((e, i) => {
    e.request.headers.push({ name: 'X-Test-Phase', value: i < 3 ? 'before' : 'after' });
  });
  const log = { version: '1.2', creator: { name: 'synthetic-example', version: '1' }, entries: rows };
  writeFileSync(new URL(label + '.har', import.meta.url), JSON.stringify({ log }, null, 2) + '\n');
}
