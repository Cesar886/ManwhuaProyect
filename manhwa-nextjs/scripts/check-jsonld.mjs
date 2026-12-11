import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'

const siteUrl = 'https://manhwa.website'
const source = await readFile(new URL('../src/lib/seo/jsonld.js', import.meta.url), 'utf8')
const legacyDomain = /manhwaimperial\.site/i

assert.doesNotMatch(source, legacyDomain, 'jsonld.js contiene el dominio anterior')

// Evaluamos los generadores reales con la URL pública; sus imports no intervienen
// en estos esquemas. Así validamos también URLs construidas dinámicamente.
const generators = runInNewContext(
  `${source.replace(/^import .*$/gm, '').replace(/^export /gm, '')}
   ({ generateOrganizationJsonLd, generateWebApplicationJsonLd,
      generateDefinedTermSetJsonLd, generateFAQJsonLd,
      generateFAQJsonLdForHome,
      generateAboutPageFAQJsonLd })`,
  { SITE_URL: siteUrl, SITE_NAME: 'Manhwa Imperial', process: { env: {} } },
)

const schemas = [
  generators.generateOrganizationJsonLd(),
  generators.generateWebApplicationJsonLd(),
  generators.generateDefinedTermSetJsonLd(),
  generators.generateFAQJsonLd({ slug: 'serie-de-prueba', title: 'Serie de prueba' }),
  generators.generateFAQJsonLdForHome(),
  generators.generateAboutPageFAQJsonLd(),
]

const siteUrlProperties = new Set([
  '@id', 'url', 'privacyPolicy', 'publishingPrinciples', 'ethicsPolicy', 'screenshot',
])

function validate(value, path = '$') {
  if (typeof value === 'string') {
    assert.doesNotMatch(value, legacyDomain, `${path} contiene el dominio anterior`)
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => validate(item, `${path}[${index}]`))
    return
  }
  if (!value || typeof value !== 'object') return

  for (const [key, item] of Object.entries(value)) {
    const itemPath = `${path}.${key}`
    if (siteUrlProperties.has(key)) {
      assert.equal(typeof item, 'string', `${itemPath} debe ser una URL`)
      assert.ok(
        item === siteUrl || item.startsWith(`${siteUrl}/`),
        `${itemPath} debe apuntar a ${siteUrl}: ${item}`,
      )
    }
    validate(item, itemPath)
  }
}

for (const schema of schemas) {
  assert.equal(schema['@context'], 'https://schema.org')
  validate(schema, schema['@type'])
}

assert.equal(schemas[0].logo.url, `${siteUrl}/logo.png`)
assert.equal(schemas[0].privacyPolicy, `${siteUrl}/politica-de-privacidad`)
assert.equal(schemas[2].hasDefinedTerm.length, 8)
for (const faq of schemas.slice(3)) {
  assert.ok(faq.mainEntity.length > 0)
}

console.log('JSON-LD verificado: Organization, WebApplication, DefinedTermSet y FAQPage')
