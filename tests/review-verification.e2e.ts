import { expect, test, type Page } from '@playwright/test';
import { injectionPayloads } from './fixtures/injection-payloads.mjs';

test.skip(
  process.env.NEXT_PUBLIC_REVIEWS_ENABLED !== 'true',
  'These scenarios require a build with reviews enabled.',
);

const api = '**/reviews';
const demoName = 'UI test customer';
const demoText = 'A review used only by the isolated browser tests.';
const sampleName = 'Sample customer';
const sampleText = 'Sample review for isolated UI checks.';

type ChallengeEvent =
  | 'before-interactive'
  | 'expired'
  | 'error'
  | 'timeout'
  | 'unsupported';
declare global {
  interface Window {
    __reviewVerification: { callback: (token: string) => void } & Record<
      `${ChallengeEvent}-callback`,
      () => void
    >;
  }
}

async function setup(
  page: Page,
  options: {
    blocked?: boolean;
    firstSaveError?: 403 | 429;
    loadFailed?: boolean;
    pendingLoad?: Promise<void>;
    pendingSave?: Promise<void>;
    reviewCount?: number;
  } = {},
) {
  const rows = Array.from({ length: options.reviewCount ?? 1 }, (_, index) =>
    index === 0
      ? { id: 'sample', name: sampleName, rating: 5, text: sampleText }
      : {
          id: `sample-${index + 1}`,
          name: `Customer ${index + 1}`,
          rating: 4,
          text: 'A full-length customer review should fit within the list. '
            .repeat(8)
            .slice(0, 400),
        },
  );
  let submissions = 0;
  await page.route(api, async (route) => {
    if (route.request().method() === 'POST') {
      submissions++;
      if (options.pendingSave) await options.pendingSave;
      if (submissions === 1 && options.firstSaveError)
        return route.fulfill({
          status: options.firstSaveError,
          json: { message: 'Private upstream detail' },
        });
      const { name, rating, text } = route.request().postDataJSON();
      const saved = { id: 'saved-by-test', name, rating, text };
      rows.unshift(saved);
      return route.fulfill({ status: 201, json: [saved] });
    }
    const loaded = structuredClone(rows);
    if (options.pendingLoad) await options.pendingLoad;
    if (options.loadFailed) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ json: loaded });
  });
  await page.route('https://challenges.cloudflare.com/**', (route) =>
    options.blocked
      ? route.abort()
      : route.fulfill({
          contentType: 'application/javascript',
          body: `window.turnstile = {
      render: (element, options) => {
        window.__reviewVerification = options;
        element.textContent = 'Verification is simulated for isolated UI tests.';
        return 'ui-test-widget';
      },
      remove: () => {}
    };`,
        }),
  );
  await page.goto('/#reviews');
  if (rows.length && !options.pendingLoad && !options.loadFailed)
    await expect(page.getByText(sampleName, { exact: true })).toHaveCount(1);
  if (!options.blocked)
    await page.waitForFunction(() => '__reviewVerification' in window);
  return () => submissions;
}

function customerReviews(page: Page) {
  return page.getByRole('region', { name: 'Customer reviews' });
}

async function fill(page: Page) {
  await page.getByRole('textbox', { name: 'Your name' }).fill(demoName);
  await page
    .getByRole('textbox', { name: 'Your cookie moment' })
    .fill(demoText);
}

async function verify(
  page: Page,
  event: 'success' | ChallengeEvent = 'success',
) {
  await page.evaluate((event) => {
    const callbacks = window.__reviewVerification;
    if (event === 'success') callbacks.callback('test-only-token');
    else callbacks[`${event}-callback`]();
  }, event);
}

async function requestSubmit(page: Page) {
  await page.locator('.review-form').evaluate(async (form: HTMLFormElement) => {
    form.requestSubmit();
    await new Promise(requestAnimationFrame);
  });
}

test('loads reviews and blocks submission until verification completes', async ({
  page,
}) => {
  const submissions = await setup(page);
  const review = customerReviews(page).getByRole('article');
  await expect(review.getByText(sampleText, { exact: false })).toBeVisible();
  await expect(review.getByText(sampleName)).toBeVisible();
  await expect(review).toMatchAriaSnapshot('- text: 5 out of 5 stars');
  await fill(page);
  await expect(
    page.getByRole('button', { name: /Share a little love/ }),
  ).toBeDisabled();
  const formStatus = page.locator('.review-form').getByRole('status');
  await expect(formStatus).toBeEmpty();
  await verify(page);
  await expect(
    page.getByRole('button', { name: /Share a little love/ }),
  ).toBeEnabled();
  await expect(formStatus).toBeEmpty();
  expect(submissions()).toBe(0);
});

test('submitting while verification is pending leaves no warning beside a later success', async ({
  page,
}) => {
  const submissions = await setup(page);
  await fill(page);
  const share = page.getByRole('button', { name: /Share a little love/ });
  await expect(share).toBeDisabled();
  await requestSubmit(page);
  await verify(page);
  await expect(share).toBeEnabled();
  await expect(page.locator('.review-status')).toBeEmpty();
  expect(submissions()).toBe(0);
});

test('publishes a review through the form and loads it after refresh', async ({
  page,
}) => {
  const submissions = await setup(page);
  await fill(page);
  await verify(page);
  const firstWidget = await page.evaluateHandle(
    () => window.__reviewVerification,
  );
  await page.getByRole('button', { name: /Share a little love/ }).click();
  await expect(page.getByRole('textbox', { name: 'Your name' })).toHaveValue(
    '',
  );
  const reviews = customerReviews(page);
  await expect(reviews.getByText(demoName)).toBeVisible();
  expect(submissions()).toBe(1);
  const formStatus = page.locator('.review-form').getByRole('status');
  await expect(formStatus).toBeHidden();
  await firstWidget.evaluate((widget) => widget.callback('consumed-token'));
  await expect(
    page.getByRole('button', { name: /Share a little love/ }),
  ).toBeDisabled();
  // A new widget must work with the script already loaded after submission.
  await verify(page);
  await expect(
    page.getByRole('button', { name: /Share a little love/ }),
  ).toBeEnabled();
  await expect(formStatus).toBeHidden();
  await page.reload();
  await expect(reviews.getByText(demoName)).toBeVisible();
});

for (const width of [390, 1440]) {
  test(`reviews scroll independently and hide the idle scrollbar at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await setup(page, { reviewCount: 20 });
    await verify(page);
    const reviews = customerReviews(page);
    const lastReview = reviews.getByText('Customer 20');
    const hidden = 'rgba(0, 0, 0, 0) rgba(0, 0, 0, 0)';
    const visible = 'rgb(125, 114, 102) rgba(0, 0, 0, 0)';
    await expect(reviews.getByRole('article')).toHaveCount(20);
    await page.getByRole('button', { name: /Share a little love/ }).focus();
    await page.keyboard.press('Tab');
    await expect(reviews).toBeFocused();
    await reviews.evaluate((list) =>
      list.scrollIntoView({ block: 'center', behavior: 'instant' }),
    );
    await expect(lastReview).not.toBeInViewport();
    const pageScroll = await page.evaluate(() => window.scrollY);
    await reviews.hover();
    await expect(reviews).toHaveCSS('scrollbar-color', hidden);
    await page.mouse.wheel(0, 240);
    await expect(reviews).toHaveCSS('scrollbar-color', visible);
    await expect
      .poll(() => reviews.evaluate((list) => list.scrollTop))
      .toBeGreaterThan(0);
    await expect(reviews).toHaveCSS('scrollbar-color', hidden);
    await page.keyboard.press('End');
    await expect(reviews).toHaveCSS('scrollbar-color', visible);
    await expect(lastReview).toBeInViewport();
    expect(await page.evaluate(() => window.scrollY)).toBe(pageScroll);
    expect(
      await reviews.evaluate((list) => list.scrollWidth - list.clientWidth),
    ).toBe(0);
    await expect(reviews).toHaveCSS('scrollbar-color', hidden);
    await page.emulateMedia({ forcedColors: 'active' });
    await expect(reviews).toHaveCSS('scrollbar-color', 'auto');
  });
}

test('the page stops at the footer with a full review list', async ({
  page,
}) => {
  await setup(page, { reviewCount: 20 });
  await expect(customerReviews(page).getByRole('article')).toHaveCount(20);
  const footer = page.locator('footer');

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const gap = await footer.evaluate((element) => {
      window.scrollTo({
        top: document.documentElement.scrollHeight,
        behavior: 'instant',
      });
      return (
        document.documentElement.clientHeight -
        element.getBoundingClientRect().bottom
      );
    });
    expect(Math.abs(gap)).toBeLessThanOrEqual(1);
  }
});

test('an empty list shows the invitation and displays the first submitted review inline', async ({
  page,
}) => {
  await setup(page, { reviewCount: 0 });
  const reviews = customerReviews(page);
  const invitation = reviews.getByText(
    'Be the first to share your cookie moment.',
  );
  await expect(invitation).toBeVisible();
  await expect(reviews.getByRole('article')).toHaveCount(0);
  await fill(page);
  await verify(page);
  await page.getByRole('button', { name: /Share a little love/ }).click();
  await expect(reviews.getByRole('article').getByText(demoName)).toBeVisible();
  await expect(invitation).toBeHidden();
});

test('a blocked verification script quietly disables sharing and preserves the draft', async ({
  page,
}) => {
  const blocked = page.waitForEvent('requestfailed', (request) =>
    request.url().startsWith('https://challenges.cloudflare.com/'),
  );
  const submissions = await setup(page, { blocked: true });
  await blocked;
  await fill(page);
  await requestSubmit(page);
  await expect(page.getByLabel('Spam verification')).toHaveCount(0);
  await expect(page.locator('.review-status')).toBeEmpty();
  await expect(
    page.getByRole('textbox', { name: 'Your cookie moment' }),
  ).toHaveValue(demoText);
  await expect(
    page.getByRole('button', { name: /Share a little love/ }),
  ).toBeDisabled();
  expect(submissions()).toBe(0);
});

for (const event of ['error', 'timeout', 'unsupported'] as const) {
  test(`a Turnstile ${event} keeps Share grey even after a late success`, async ({
    page,
  }) => {
    const submissions = await setup(page);
    const share = page.getByRole('button', { name: /Share a little love/ });
    await expect(share).toBeDisabled();
    const grey = await share.evaluate(
      (button) => getComputedStyle(button).backgroundColor,
    );
    await fill(page);
    await verify(page);
    await expect(share).toBeEnabled();
    await expect(share).not.toHaveCSS('background-color', grey);
    await verify(page, event);
    await expect(page.getByLabel('Spam verification')).toHaveCount(0);
    await verify(page, 'expired');
    await verify(page);
    await requestSubmit(page);
    await expect(share).toBeDisabled();
    await expect(share).toHaveCSS('background-color', grey);
    await expect(page.locator('.review-status')).toBeEmpty();
    await expect(page.getByRole('textbox', { name: 'Your name' })).toHaveValue(
      demoName,
    );
    await expect(
      page.getByRole('textbox', { name: 'Your cookie moment' }),
    ).toHaveValue(demoText);
    expect(submissions()).toBe(0);
  });
}

test('failure during form validation cannot submit a stale token', async ({
  page,
}) => {
  const submissions = await setup(page);
  await fill(page);
  await verify(page);
  const share = page.getByRole('button', { name: /Share a little love/ });
  await expect(share).toBeEnabled();
  await page.locator('.review-form').evaluate((form: HTMLFormElement) => {
    form.requestSubmit();
    window.__reviewVerification['error-callback']();
  });
  await expect(page.getByLabel('Spam verification')).toHaveCount(0);
  await expect(share).toBeDisabled();
  await expect(page.locator('.review-status')).toBeEmpty();
  await expect(page.getByRole('textbox', { name: 'Your name' })).toHaveValue(
    demoName,
  );
  expect(submissions()).toBe(0);
});

test('renewing expired verification on window focus enables sharing without a second status', async ({
  page,
}) => {
  const submissions = await setup(page);
  await fill(page);
  const share = page.getByRole('button', { name: /Share a little love/ });
  const formStatus = page.locator('.review-form').getByRole('status');
  await verify(page);
  await expect(share).toBeEnabled();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await verify(page, 'expired');
  await expect(share).toBeDisabled();
  await requestSubmit(page);
  await expect(formStatus).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await verify(page, 'before-interactive');
  await expect(share).toBeDisabled();
  await verify(page);
  await expect(share).toBeEnabled();
  await expect(formStatus).toBeHidden();
  expect(submissions()).toBe(0);
});

test('a server verification rejection disables sharing for the rest of the page visit', async ({
  page,
}) => {
  const submissions = await setup(page, { firstSaveError: 403 });
  await fill(page);
  await verify(page);
  const share = page.getByRole('button', { name: /Share a little love/ });
  await share.click();
  await expect(page.getByLabel('Spam verification')).toHaveCount(0);
  await verify(page);
  await requestSubmit(page);
  await expect(share).toBeDisabled();
  await expect(page.locator('.review-status')).toBeEmpty();
  await expect(
    page.getByRole('textbox', { name: 'Your cookie moment' }),
  ).toHaveValue(demoText);
  expect(submissions()).toBe(1);
  await page.reload();
  await page.waitForFunction(() => '__reviewVerification' in window);
  await expect(share).toBeDisabled();
  await verify(page);
  await expect(share).toBeEnabled();
});

test('a rate limit keeps its message and accepts a fresh verification for another attempt', async ({
  page,
}) => {
  const submissions = await setup(page, { firstSaveError: 429 });
  await fill(page);
  await verify(page);
  const share = page.getByRole('button', { name: /Share a little love/ });
  await share.click();
  await expect(page.locator('.review-status')).toContainText(
    'Too many reviews',
  );
  await expect(share).toBeDisabled();
  await verify(page);
  await share.click();
  await expect(page.getByRole('textbox', { name: 'Your name' })).toHaveValue(
    '',
  );
  expect(submissions()).toBe(2);
});

test('the review panel aligns with the submission form across breakpoints', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await setup(page, { reviewCount: 20 });
  await fill(page);
  await page.getByRole('textbox', { name: 'Your name' }).fill('   ');
  await verify(page);
  await page.getByRole('button', { name: /Share a little love/ }).click();
  const widget = page.getByLabel('Spam verification');
  const status = page.locator('.review-status');
  await expect(status).toContainText('Please add your name');
  for (const width of [320, 390, 900, 901, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const [form, heading, panel, field, verification, notice] =
      await Promise.all(
        [
          page.locator('.review-form'),
          page.locator('.reviews-heading'),
          page.locator('.review-panel'),
          page.getByRole('textbox', { name: 'Your name' }),
          widget,
          status,
        ].map((locator) => locator.boundingBox()),
      );
    if (!form || !heading || !panel || !field || !verification || !notice)
      throw new Error('Review layout is missing');
    expect(form.x).toBeGreaterThanOrEqual(0);
    expect(form.x + form.width).toBeLessThanOrEqual(width);
    expect(verification.width).toBeGreaterThanOrEqual(300);
    expect(verification.width).toBeCloseTo(field.width, 0);
    expect(verification.x).toBeCloseTo(field.x, 0);
    expect(verification.height).toBeLessThan(verification.width);
    expect(notice.y).toBeGreaterThanOrEqual(
      verification.y + verification.height,
    );
    if (width === 1920) {
      expect(form.x).toBeLessThan(width * 0.14);
      expect(form.width).toBeGreaterThan(width * 0.3);
    }
    expect(form.x).toBeCloseTo(heading.x, 0);
    expect(form.y).toBeGreaterThanOrEqual(heading.y + heading.height);
    expect(panel.width).toBeCloseTo(form.width, 0);
    if (width <= 900) {
      expect(panel.x).toBeCloseTo(form.x, 0);
      expect(panel.y).toBeGreaterThanOrEqual(form.y + form.height);
    } else {
      expect(panel.y).toBeCloseTo(form.y, 0);
      expect(panel.height).toBeCloseTo(form.height, 0);
      const columnGap = panel.x - (form.x + form.width);
      expect(columnGap).toBeGreaterThan(0);
      expect(columnGap).toBeLessThanOrEqual(32);
    }
  }
});

test('stored hostile review fields remain text after submission and reload', async ({
  page,
}) => {
  const submissions = await setup(page);
  const name = '<img src=x onerror=alert(1)>';
  const text =
    '<script>alert(1)</script><svg onload=alert(1)> SELECT * FROM reviews; --';
  const dialogs: string[] = [];
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.message());
    await dialog.dismiss();
  });
  await page.getByRole('textbox', { name: 'Your name' }).fill(name);
  await page.getByRole('textbox', { name: 'Your cookie moment' }).fill(text);
  await verify(page);
  await page.getByRole('button', { name: /Share a little love/ }).click();
  for (const reload of [false, true]) {
    if (reload) await page.reload();
    const review = customerReviews(page)
      .getByRole('article')
      .filter({ hasText: text });
    await expect(review).toBeVisible();
    await expect(review.locator('blockquote')).toHaveText(`“${text}”`);
    await expect(review.getByText(name, { exact: true })).toBeVisible();
    // Assert safe DOM structure even if CSP would independently prevent execution.
    await expect(
      review.locator('[onerror], [onload], script, img, iframe'),
    ).toHaveCount(0);
  }
  expect(dialogs).toEqual([]);
  expect(submissions()).toBe(1);
});

for (const { name, text } of injectionPayloads) {
  test(`loaded review renders ${name} as inert text`, async ({ page }) => {
    await page.route('**/reviews', (route) =>
      route.fulfill({
        json: [
          {
            id: 'hostile',
            name: '<img src=x onerror=alert(1)>',
            rating: 5,
            text,
          },
        ],
      }),
    );
    await page.route('https://challenges.cloudflare.com/**', (route) =>
      route.abort(),
    );
    const dialogs: string[] = [];
    page.on('dialog', async (dialog) => {
      dialogs.push(dialog.message());
      await dialog.dismiss();
    });
    await page.goto('/#reviews');
    const review = customerReviews(page).getByRole('article');
    await expect(review.locator('blockquote')).toHaveText(`“${text}”`);
    await expect(
      review.locator('script, img, iframe, a, [onerror], [onload]'),
    ).toHaveCount(0);
    await expect(
      review.getByText('<img src=x onerror=alert(1)>', { exact: true }),
    ).toBeVisible();
    expect(dialogs).toEqual([]);
  });
}

test('returning to the tab reflects a removed review and a reload keeps it removed', async ({
  page,
}) => {
  await page.clock.install();
  await setup(page);
  const reviews = customerReviews(page);
  await page.route(api, (route) => route.fulfill({ json: [] }));
  await page.clock.fastForward(10);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    reviews.getByText('Be the first to share', { exact: false }),
  ).toBeVisible();
  await expect(reviews.getByRole('article')).toHaveCount(0);
  await page.reload();
  await expect(
    reviews.getByText('Be the first to share', { exact: false }),
  ).toBeVisible();
});

test('publishing after a failed refresh keeps old reviews hidden', async ({
  page,
}) => {
  await setup(page);
  await page.route(api, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ status: 503, json: {} })
      : route.fallback(),
  );
  await page.evaluate(() => {
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
  });
  const reviews = customerReviews(page);
  await expect(
    reviews.getByText('We couldn’t load reviews.', { exact: false }),
  ).toBeVisible();
  await expect(reviews.getByRole('article')).toHaveCount(0);
  await fill(page);
  await verify(page);
  await page.getByRole('button', { name: /Share a little love/ }).click();
  await expect(reviews.getByText(demoName)).toBeVisible();
  await expect(reviews.getByRole('article')).toHaveCount(1);
});

test('failed reads remain visible without automatic retries', async ({
  page,
}) => {
  await page.clock.install();
  let reads = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/reviews') && request.method() === 'GET')
      reads++;
  });
  await setup(page, { loadFailed: true });
  await expect(
    customerReviews(page).getByText('We couldn’t load reviews.', {
      exact: false,
    }),
  ).toBeVisible();
  await page.clock.fastForward(60_000);
  expect(reads).toBe(1);
});

test('a slow initial read cannot replace a confirmed submission or cause another fetch', async ({
  page,
}) => {
  let release!: () => void;
  const pendingLoad = new Promise<void>((resolve) => {
    release = resolve;
  });
  let reads = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/reviews') && request.method() === 'GET')
      reads++;
  });
  const submissions = await setup(page, { pendingLoad });
  try {
    await fill(page);
    await verify(page);
    await page.getByRole('button', { name: /Share a little love/ }).click();
    await expect(page.getByRole('textbox', { name: 'Your name' })).toHaveValue(
      '',
    );
  } finally {
    release();
  }
  const reviews = customerReviews(page);
  await expect(reviews.getByText('Loading sweet words…')).toBeHidden();
  await expect(
    reviews.getByRole('article').filter({ hasText: demoText }),
  ).toBeVisible();
  expect(submissions()).toBe(1);
  expect(reads).toBe(1);
});

test('form validation rejects whitespace without consuming verification', async ({
  page,
}) => {
  const submissions = await setup(page);
  await fill(page);
  await page.getByRole('textbox', { name: 'Your name' }).fill('   ');
  await verify(page);
  await page.getByRole('button', { name: /Share a little love/ }).click();
  await expect(page.locator('.review-status')).toContainText(
    'Please add your name',
  );
  expect(submissions()).toBe(0);
  await expect(page.getByRole('textbox', { name: 'Your name' })).toHaveValue(
    '   ',
  );
  await page.getByRole('textbox', { name: 'Your name' }).fill(demoName);
  await expect(page.locator('.review-status')).toBeHidden();
  await expect(
    page.getByRole('button', { name: /Share a little love/ }),
  ).toBeEnabled();
});

test('rapid submissions send one trimmed review with the chosen rating and reset on success', async ({
  page,
}) => {
  let release!: () => void;
  const pendingSave = new Promise<void>((resolve) => {
    release = resolve;
  });
  const payloads: unknown[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/reviews') && request.method() === 'POST')
      payloads.push(request.postDataJSON());
  });
  const submissions = await setup(page, { pendingSave });
  await page
    .getByRole('textbox', { name: 'Your name' })
    .fill(`  ${demoName}  `);
  await page
    .getByRole('textbox', { name: 'Your cookie moment' })
    .fill(`  ${demoText}  `);
  await page.getByRole('radio', { name: '2 stars', exact: true }).check();
  await verify(page);
  await expect(
    page.getByRole('button', { name: /Share a little love/ }),
  ).toBeEnabled();
  try {
    await page.locator('.review-form').evaluate((form: HTMLFormElement) => {
      form.requestSubmit();
      form.requestSubmit();
    });
    await expect.poll(submissions).toBe(1);
    await expect(page.getByRole('button', { name: /Sharing/ })).toBeDisabled();
    await expect(
      page.getByRole('textbox', { name: 'Your name' }),
    ).toHaveAttribute('readonly', '');
  } finally {
    release();
  }
  expect(payloads).toEqual([
    {
      name: demoName,
      text: demoText,
      rating: 2,
      turnstileToken: 'test-only-token',
    },
  ]);
  await expect(page.getByRole('textbox', { name: 'Your name' })).toHaveValue(
    '',
  );
  await expect(
    page.getByRole('radio', { name: '5 stars', exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole('button', { name: /Share a little love/ }),
  ).toBeDisabled();
});
