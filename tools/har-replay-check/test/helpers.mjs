export const header = (name, value) => ({ name, value });
export const fixture = (...entries) => ({ log: { version: '1.2', entries } });
export function row(body, { path = 'a', method = 'GET', headers = [], status = 200,
  post, location, responseHeaders = [] } = {}) {
  const request = { method, headers, url: 'https://test.example/' + path };
  if (post !== undefined) request.postData = typeof post === 'string' ? { text: post } : post;
  const response = { status, headers: responseHeaders.slice(),
    content: typeof body === 'string' ? { text: body } : body };
  if (location !== undefined) response.headers.push(header('Location', location));
  return { request, response };
}
