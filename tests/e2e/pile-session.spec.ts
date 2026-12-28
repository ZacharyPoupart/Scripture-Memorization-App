import { expect, test } from '@playwright/test';
import { addVerse, blockLookups, JOHN316, openApp, PSALM23_1, ROMANS8_28, finishFlashcard, autoDismissMilestones } from './helpers';

test.beforeEach(async ({ page }) => {
  await autoDismissMilestones(page);
});

test('reviewing a whole pile flows verse to verse and updates the schedule', async ({ page }) => {
  await blockLookups(page);
  await openApp(page);
  for (const v of [JOHN316, PSALM23_1, ROMANS8_28]) await addVerse(page, v);

  await page.goto('/#/pile/daily');
  await expect(page.getByTestId('start-pile')).toContainText('Start · 3 verses');
  await page.getByTestId('start-pile').click();

  const order = [JOHN316, PSALM23_1, ROMANS8_28]; // longest-in-pile first = order added
  for (const [i] of order.entries()) {
    await expect(page.getByTestId('review').locator('.sub')).toHaveText(`Verse ${i + 1} of 3`);
    await finishFlashcard(page);
    await expect(page.getByTestId('verse-result')).toBeVisible();
    // the coins wait for the end (v1.87.3): none on the card, the run's total on the summary
    await expect(page.getByTestId('seeds-gain')).toHaveCount(0);
    await expect(page.getByTestId('daily-count')).toContainText('1 of 3 today');
    // flows on by itself
  }
  await expect(page.getByTestId('session-summary')).toBeVisible({ timeout: 5000 });
  await expect(page.getByTestId('session-summary')).toContainText('3 verses reviewed · 3 counted');
  await expect(page.getByTestId('session-seeds')).toContainText(/\+\d+ coins/); // the run's total, at the end
  await page.getByTestId('session-done').click();

  // each Daily verse now needs a 2 hour gap before its 2nd review
  await page.goto('/#/pile/daily');
  await expect(page.getByTestId('status').first()).toContainText('Next review in 2 hr');
  await expect(page.getByTestId('start-pile')).toContainText('Nothing due');
  // …but "all" lets you practise anyway
  await page.getByRole('button', { name: /All \(3\)/ }).click();
  await expect(page.getByTestId('start-pile')).toContainText('Start · 3 verses');
});

test('"today\'s reviews" from Home runs every ready verse in the chosen mode', async ({ page }) => {
  await blockLookups(page);
  await openApp(page);
  await addVerse(page, JOHN316);
  await addVerse(page, PSALM23_1);
  await page.goto('/#/');
  await page.getByRole('button', { name: 'Type', exact: true }).click();
  await page.getByTestId('start-today').click();
  await expect(page.getByTestId('review')).toHaveAttribute('data-mode', 'type');
  await expect(page.getByTestId('review').locator('.sub')).toHaveText('Verse 1 of 2');
});

test('a Weekly, Monthly or Yearly pile can be reviewed whole in one tap, even when nothing is due', async ({ page }) => {
  await blockLookups(page);
  await openApp(page);
  await addVerse(page, JOHN316);
  // a verse that has just moved up from Daily has nothing due in Weekly yet
  await page.getByTestId('verse-card').first().click();
  await page.getByTestId('move').click();
  await page.getByTestId('move-weekly').click();
  await page.goto('/#/pile/weekly');
  await expect(page.getByTestId('start-pile')).toBeEnabled();
  await expect(page.getByTestId('start-pile')).toContainText('Review all · 1 verse');
  await expect(page.getByRole('button', { name: /Only due/ })).toHaveCount(0);
  await page.getByTestId('start-pile').click();
  await expect(page.getByTestId('review')).toBeVisible();
  await expect(page.getByTestId('card-front')).toBeVisible();
});

test('closing a pile review part way still shows what you earned; closing before any review just closes', async ({ page }) => {
  await blockLookups(page);
  await openApp(page);
  for (const v of [JOHN316, PSALM23_1, ROMANS8_28]) await addVerse(page, v);

  // nothing reviewed yet: the X just goes back
  await page.goto('/#/pile/daily');
  await page.getByTestId('start-pile').click();
  await expect(page.getByTestId('card-front')).toBeVisible();
  await page.getByTestId('close-review').click();
  await expect(page.getByTestId('session-summary')).toHaveCount(0);
  await expect(page).toHaveURL(/#\/pile\/daily|#\/$/);

  // one verse reviewed of three, then the X: the summary says so, with the coins
  await page.goto('/#/pile/daily');
  await page.getByTestId('start-pile').click();
  await finishFlashcard(page);
  await expect(page.getByTestId('verse-result')).toBeVisible();
  await page.getByTestId('close-review').click();
  await expect(page.getByTestId('session-summary')).toContainText('1 verse reviewed · 1 counted');
  await expect(page.getByTestId('session-seeds')).toContainText(/\+\d+ coin/);
  await page.getByTestId('session-done').click();
  await expect(page.getByTestId('session-summary')).toHaveCount(0);
});
