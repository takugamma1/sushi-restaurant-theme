/**
 * Static regression checks on the Liquid structure of the cart drawer.
 *
 * Guards the "toggle only works after a refresh" bug: the fulfillment module
 * must load from the always-rendered drawer markup, never from the snippet
 * that only renders when the cart has items (scripts injected by a section
 * morph do not execute).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('cart-fulfillment snippet contains no script tag (morphed-in scripts never run)', () => {
  const snippet = read('snippets/cart-fulfillment.liquid');
  assert.ok(!/<script[^>]*asset_url/.test(snippet), 'move script loading to header-actions.liquid instead');
});

test('header-actions loads cart-fulfillment.js unconditionally with the drawer', () => {
  const header = read('snippets/header-actions.liquid');
  const scriptAt = header.indexOf("'cart-fulfillment.js' | asset_url");
  assert.ok(scriptAt !== -1, 'cart-fulfillment.js must be loaded from header-actions.liquid');

  // Must sit between the drawer dialog and the end of the drawer component —
  // i.e. outside the cart.empty? conditional, so it loads on first visit too.
  const dialogEnd = header.indexOf('</dialog>');
  const drawerEnd = header.indexOf('</cart-drawer-component>');
  assert.ok(dialogEnd !== -1 && drawerEnd !== -1, 'expected drawer markup present');
  assert.ok(scriptAt > dialogEnd && scriptAt < drawerEnd, 'script tag must be outside the cart.empty? branches');
});

test('menu page category tabs prefer the admin-set collection image', () => {
  const menu = read('sections/restaurant-menu.liquid');
  assert.ok(
    menu.includes('assign tab_image = tab_collection.featured_image'),
    'tab image must come from collection.featured_image (admin image first, product photo as fallback)'
  );
  assert.ok(
    !menu.includes('tab_collection.products.first.featured_image | default: tab_collection.image'),
    'first-product image must not take priority over the admin collection image'
  );
});

test('language switcher: dropdown by the order button, row in the drawer, nav stays clean', () => {
  assert.ok(
    read('snippets/header-row.liquid').includes("render 'language-switcher', context: 'dropdown'"),
    'actions column (next to the order CTA) must render the dropdown variant'
  );
  assert.ok(
    read('snippets/header-restaurant-drawer.liquid').includes("render 'language-switcher', context: 'drawer'"),
    'mobile drawer must render the row variant'
  );
  assert.ok(
    !read('snippets/header-restaurant-nav.liquid').includes('language-switcher'),
    'centered nav must not contain the switcher (menu items stay centered)'
  );
  assert.ok(
    read('sections/header.liquid').includes("render 'language-switcher', context: 'sticky'"),
    'header must render the mobile sticky floating language button'
  );
  const sw = read('snippets/language-switcher.liquid');
  assert.ok(sw.includes('localization.available_languages'), 'switcher lists published languages dynamically');
  assert.ok(sw.includes('remove_first: current_root'), 'switcher strips the current locale prefix from the path');
  assert.ok(sw.includes('lang-dd--sticky'), 'sticky variant exists');
});

test('chopsticks widget is rendered and gates delivery checkout server-side', () => {
  const snippet = read('snippets/cart-fulfillment.liquid');
  assert.ok(snippet.includes('data-cf-sticks'), 'fulfillment block renders the chopsticks widget');
  assert.ok(snippet.includes("cart.attributes['Клечки']"), 'widget reads the Клечки cart attribute');
  const summary = read('snippets/cart-summary.liquid');
  assert.ok(summary.includes("cart.attributes['Клечки'] == blank"), 'checkout is blocked when delivery has no chopsticks count');
  assert.ok(summary.includes('data-cf-blocked-reason'), 'blocked button carries the reason for the drawer JS');
});

test('contact phone is rendered and gates checkout for every order type', () => {
  const snippet = read('snippets/cart-fulfillment.liquid');
  assert.ok(snippet.includes('data-cf-phone'), 'fulfillment block renders the phone input');
  assert.ok(snippet.includes("cart.attributes['Телефон']"), 'input reads the Телефон cart attribute');
  const summary = read('snippets/cart-summary.liquid');
  assert.ok(summary.includes("cart.attributes['Телефон'] == blank"), 'checkout is blocked without a phone');
  const phoneGate = summary.indexOf("cart.attributes['Телефон'] == blank");
  const deliveryBlockEnd = summary.indexOf('endif', summary.indexOf("assign cf_blocked_reason = 'sticks'"));
  assert.ok(phoneGate > deliveryBlockEnd, 'phone gate sits outside the delivery-only block so pickup needs it too');
});

test('address capture has no Google Maps dependency (no API key, no billing)', () => {
  const snippet = read('snippets/cart-fulfillment.liquid');
  const js = read('assets/cart-fulfillment.js');
  for (const [name, source] of [['snippet', snippet], ['module', js]]) {
    assert.ok(!/googleapis|google\.maps|maps-key|AIza/.test(source), `${name} must not reference Google Maps`);
  }
  assert.ok(snippet.includes('data-cf-details'), 'dialog has the number / entrance / floor field');
  assert.ok(snippet.includes('data-cf-locate'), 'dialog has the current-location button');
  assert.ok(snippet.includes('OpenStreetMap'), 'OpenStreetMap attribution is shown');
});

test('delivery pause: both snippets use the same end time and the popup is trilingual', () => {
  const snippet = read('snippets/cart-fulfillment.liquid');
  const summary = read('snippets/cart-summary.liquid');
  const until = (source) => source.match(/assign delivery_paused_until = (\d+)/)?.[1];
  assert.ok(until(snippet), 'fulfillment snippet defines the pause end time');
  assert.equal(until(snippet), until(summary), 'drawer UI and checkout gate must agree on the end time');
  assert.ok(summary.includes("assign cf_blocked_reason = 'paused'"), 'checkout is gated server-side while paused');
  assert.ok(snippet.includes('cf-pause-dialog') && snippet.includes('data-cf-pause-pickup'), 'popup with a pickup call to action');
  for (const text of ['Доставката е временно недостъпна', 'Delivery is temporarily unavailable', 'Доставка временно недоступна']) {
    assert.ok(snippet.includes(text), `popup text present: ${text}`);
  }
});

test('packaging boxes: requirement computed in the drawer, box line locked in the cart list', () => {
  const snippet = read('snippets/cart-fulfillment.liquid');
  assert.ok(snippet.includes("all_products['opakovka']"), 'box product looked up by handle');
  assert.ok(snippet.includes('assign box_capacity = 12'), 'one box per 12 loose pieces');
  assert.ok(snippet.includes('loose_pieces | plus: 11 | divided_by: box_capacity'), 'rounds up: 13 pieces → 2 boxes');
  assert.ok(snippet.includes('data-box-required'), 'required count exposed to the JS');
  for (const h of ['setove', 'vecherya-za-dvama', 'poke', 'topli-predlozheniya']) {
    assert.ok(snippet.includes(`handles contains '${h}'`), `${h} counts as own packaging`);
  }
  const products = read('snippets/cart-products.liquid');
  assert.ok(products.includes("item.product.handle == 'opakovka'"), 'box line has no quantity/remove controls');
});

test('cart updates from the fulfillment module use the hydration morph', () => {
  const js = read('assets/cart-fulfillment.js');
  assert.ok(js.includes("morphSection(sectionId, html, 'hydration')"), "a 'full' morph breaks the open drawer dialog");
});

test('cake upsell: card under the cart lines, hidden once the cake is in the cart, module loaded with the drawer', () => {
  const header = read('snippets/header-actions.liquid');
  const snippet = read('snippets/cart-upsell.liquid');

  const renderAt = header.indexOf("render 'cart-upsell', section_id: section.id");
  const itemsStart = header.indexOf('class="cart-drawer__items"');
  const summaryStart = header.indexOf('class="cart-drawer__summary"');
  assert.ok(renderAt !== -1, 'drawer renders the upsell card');
  assert.ok(renderAt > itemsStart && renderAt < summaryStart, 'card sits under the cart lines, above the fulfillment block');

  assert.ok(!/<script/.test(snippet), 'snippet has no script tag (morphed-in scripts never run)');
  const scriptAt = header.indexOf("'cart-upsell.js' | asset_url");
  const dialogEnd = header.indexOf('</dialog>');
  const drawerEnd = header.indexOf('</cart-drawer-component>');
  assert.ok(scriptAt > dialogEnd && scriptAt < drawerEnd, 'module loads with the drawer even when the cart is empty');

  assert.ok(snippet.includes('item.product.handle == cake_handle'), 'checks the cart for the cake');
  assert.ok(snippet.includes('cake_in_cart == false'), 'card is not rendered while the cake is in the cart');
  assert.ok(snippet.includes('cake.available'), 'card is inert when the cake is sold out / unpublished');
  assert.ok(snippet.includes('data-cart-upsell-add') && snippet.includes('data-order-action'), 'add button obeys the working-hours gate');
  for (const text of ['Опитайте парче', 'Try a piece', 'Попробуйте кусочек']) {
    assert.ok(snippet.includes(text), `upsell text present: ${text}`);
  }
});

test('cake promo popup: menu page only, × + add to cart, once per session, same product as the upsell', () => {
  const menu = read('sections/restaurant-menu.liquid');
  const popup = read('snippets/cake-promo-popup.liquid');
  const upsell = read('snippets/cart-upsell.liquid');

  const renderAt = menu.indexOf("render 'cake-promo-popup'");
  assert.ok(renderAt !== -1, 'menu section renders the popup');
  const guard = menu.lastIndexOf('{%- if is_menu_page -%}', renderAt);
  assert.ok(guard !== -1 && renderAt - guard < 80, 'popup is rendered only on the menu page (not the home preview)');

  const handle = (source) => source.match(/assign cake_handle = '([^']+)'/)?.[1];
  assert.ok(handle(popup), 'popup names the cake product');
  assert.equal(handle(popup), handle(upsell), 'popup and drawer upsell point at the same product');

  assert.ok(popup.includes('<dialog') && popup.includes('data-cake-promo-close'), 'popup has the × close button');
  assert.ok(popup.includes('data-cake-promo-add') && popup.includes('data-order-action'), 'add button obeys the working-hours gate');
  assert.ok(popup.includes('cake_in_cart == false'), 'not shown when the cake is already in the cart');
  assert.ok(popup.includes('mango_cake_promo_seen') && popup.includes('sessionStorage'), 'shown once per browser session');
  assert.ok(popup.includes("document.querySelector('dialog[open]')"), 'never stacks on another open dialog');
  for (const text of ['Само за ограничено време', 'Limited time only', 'Только ограниченное время']) {
    assert.ok(popup.includes(text), `popup text present: ${text}`);
  }
});

test('Black Friday: one switch drives the banner, the menu prices and the pickup code', () => {
  const state = read('snippets/black-friday.liquid');
  for (const name of ['bf_percent', 'bf_start', 'bf_end']) {
    assert.match(state, new RegExp(`assign ${name} = `), `the switch defines ${name}`);
  }
  // Explicit UTC offset, so the start and the end do not depend on how the server reads a bare time.
  assert.match(state, /assign bf_start = '\d{4}-\d\d-\d\d \d\d:\d\d:\d\d \+0[23]00'/);
  assert.match(state, /assign bf_end = '\d{4}-\d\d-\d\d \d\d:\d\d:\d\d \+0[23]00'/);

  // Nobody else hardcodes dates or the percent: they all ask the switch.
  const consumers = [
    'snippets/black-friday-banner.liquid',
    'sections/restaurant-menu.liquid',
    'snippets/restaurant-product-modal.liquid',
    'snippets/cart-fulfillment.liquid',
  ];
  for (const file of consumers) {
    assert.ok(read(file).includes("render 'black-friday'"), `${file} reads the switch`);
  }

  // Static render from the layout, above the header, so an admin edit cannot drop it.
  const layout = read('layout/theme.liquid');
  assert.ok(layout.includes("{% render 'black-friday-banner' %}"));
  assert.ok(layout.indexOf("render 'black-friday-banner'") < layout.indexOf('id="header-group"'), 'banner sits above the header');

  const banner = read('snippets/black-friday-banner.liquid');
  for (const text of ['на цялото меню', 'off the entire menu', 'на всё меню', 'не важи за доставката']) {
    assert.ok(banner.includes(text), `banner text present: ${text}`);
  }

  // Pickup: the code and the −10% badge are conditional, PICKUP10 is stripped while the campaign runs.
  const fulfillment = read('snippets/cart-fulfillment.liquid');
  assert.ok(fulfillment.includes('data-discount-code="{{ pickup_code }}"'));
  assert.ok(fulfillment.includes('data-strip-discount-codes="{{ strip_codes }}"'));
  assert.ok(fulfillment.includes("assign strip_codes = 'PICKUP10'"));
  assert.match(fulfillment, /if bf_percent == 0 -%}\s*<span class="cart-fulfillment__badge">−10%<\/span>/);
});
