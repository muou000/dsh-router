'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');

// Only the decision endpoint is simulated. The registered plugin performs HTTP
// dispatch, payload projection, decoding, fallback and candidate selection.
async function startExtension(root) {
  const server = http.createServer(async (request, response) => {
    try {
      if (request.method !== 'POST' || request.url !== '/decision') {
        response.writeHead(404).end(); return;
      }
      const chunks = [];
      let length = 0;
      for await (const chunk of request) {
        length += chunk.length;
        if (length > 65536) { response.writeHead(413).end(); return; }
        chunks.push(chunk);
      }
      const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const scenario = fs.readFileSync(path.join(root, 'scenario'), 'utf8');
      fs.appendFileSync(path.join(root, 'observations.jsonl'), JSON.stringify({
        event: 'http-decision', method: request.method, fields: Object.keys(payload).sort(),
        categories: payload.route.categories.map(c => c.id),
        latestUser: payload.latest_user.map(part => part.text).join(''),
      }) + '\n');
      if (scenario === 'ext-fallback') { response.writeHead(503).end(); return; }
      const category = scenario === 'ext-select' ? 'review' : 'write';
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ category, group: 'regular' }));
    } catch { response.writeHead(400).end(); }
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  return { endpoint: `http://127.0.0.1:${server.address().port}/decision`,
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }) };
}
module.exports = { startExtension };
