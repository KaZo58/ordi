// The page people see when they come back from their bank. It opens in the browser, also for
// people who started in the Android app, so it only says how it went and where to go on.

import { createTranslate } from '../src/i18n/format.ts';

const escape = (value) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function bankPage(res, { result, language, home }) {
  const t = createTranslate(language);
  const button = home ? `<p><a href="${escape(home)}/#/bank">${escape(t('bank.back.open'))}</a></p>` : '';
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
  res.end(`<!doctype html>
<html lang="${language}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ordi</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 17px/1.5 system-ui, sans-serif; max-width: 30rem; margin: 15vh auto 0; padding: 0 24px; }
  h1 { font-size: 26px; line-height: 1.2; }
  a { display: inline-block; margin-top: 8px; padding: 12px 20px; border: 1px solid; border-radius: 12px; color: inherit; font-weight: 600; text-decoration: none; }
</style>
<h1>${escape(t(`bank.back.${result}.title`))}</h1>
<p>${escape(t(`bank.back.${result}.text`))}</p>
${button}
</html>
`);
}
