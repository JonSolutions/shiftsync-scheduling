#!/usr/bin/env node
/* eslint-disable no-console */

const http = require('http');
const fs = require('fs');
const path = require('path');

const FIXTURE_OUT = '/logs/verifier/fixture.json';
const BACKEND_PORT = process.env.BACKEND_PORT || 5000;
const BACKEND_HOST = 'localhost';

function getJson(pathName) {
  return new Promise((resolve, reject) => {
    http
      .get({ host: BACKEND_HOST, port: BACKEND_PORT, path: pathName }, (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw));
          } catch (err) {
            reject(err);
          }
        });
      })
      .on('error', reject);
  });
}

async function main() {
  // ShiftSync's employees (Alice, Bob) are pre-seeded by the backend
  // itself at startup -- there is no creation endpoint for them, so the
  // fixture just captures their current, already-existing state rather
  // than creating anything new.
  const data = await getJson('/api/data');

  const fixture = { employees: data.employees };

  fs.mkdirSync(path.dirname(FIXTURE_OUT), { recursive: true });
  fs.writeFileSync(FIXTURE_OUT, JSON.stringify(fixture, null, 2));

  console.log(`fixture written to ${FIXTURE_OUT}: ${JSON.stringify(fixture)}`);
  console.log('SEED_OK');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('SEED_FAILED:', err && err.stack ? err.stack : err);
    process.exit(1);
  });
