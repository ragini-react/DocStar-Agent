import { test } from 'node:test'
import assert from 'node:assert/strict'
import { publicListingUrl } from '../../src/agent/listingUrl.js'
import { irrelevantReason } from '../../src/agent/discovery.js'

test('a listing must be a page on the platform itself, not an account profile or another site', () => {
  assert.equal(publicListingUrl('https://github.com/docstar', 'https://github.com/punkpeye'), null)
  assert.equal(publicListingUrl('https://huggingface.co/DocStar', 'https://huggingface.co/'), null)
  assert.equal(publicListingUrl('https://www.kaggle.com/docstarsupport', 'https://www.kaggle.com/'), null)
  assert.equal(publicListingUrl('https://findstack.com/products/abc/confirmation', 'https://findstack.com/'), null)
  assert.equal(publicListingUrl('https://devhunt.org/', 'https://devhunt.org/'), null) // the home page is not the listing
  assert.equal(publicListingUrl('https://other.site/tool/docstar', 'https://devhunt.org/'), null)
  assert.equal(publicListingUrl('https://devhunt.org/tool/docstar', 'https://devhunt.org/'), 'https://devhunt.org/tool/docstar')
  assert.equal(publicListingUrl('https://www.indiehackers.com/product/docstar', 'https://indiehackers.com'), 'https://www.indiehackers.com/product/docstar')
  assert.equal(publicListingUrl('https://github.com/punkpeye/awesome-mcp-servers', 'https://github.com/punkpeye'), 'https://github.com/punkpeye/awesome-mcp-servers')
})

test('discovery skips site types that never give DocStar a listing', () => {
  assert.match(irrelevantReason({ name: 'Firefox Add-ons', homepage: 'https://addons.mozilla.org' }), /extension/)
  assert.match(irrelevantReason({ name: 'Awesome REST', homepage: 'https://github.com/marmelab/awesome-rest' }), /repository/)
  assert.match(irrelevantReason({ name: 'PyPI', homepage: 'pypi.org' }), /package/)
  assert.equal(irrelevantReason({ name: 'SaaSHub', homepage: 'https://www.saashub.com' }), null)
  assert.equal(irrelevantReason({ name: 'Glama', homepage: 'https://glama.ai' }), null)
})
