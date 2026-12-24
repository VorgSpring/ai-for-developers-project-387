import { expect, test } from '@playwright/test';

test('guest selects a free slot starting from the home page', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1, name: 'Календарь звонков' })).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'Записаться' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Запись на звонок' })).toBeVisible();

  const calendar = page.getByRole('region', { name: 'Календарь' });
  await calendar
    .getByRole('button', { name: 'свободно слотов: 18', disabled: false })
    .first()
    .click();

  const next = page.getByRole('button', { name: 'Продолжить' });
  await expect(next).toBeDisabled();
  await page.getByRole('button', { name: '09:00 - 09:30 Свободно' }).click();

  await expect(
    page.getByRole('region', { name: 'Информация' }).getByText('09:00 - 09:30'),
  ).toBeVisible();
  await expect(next).toBeEnabled();
});

test('guest books a slot, and the slot becomes taken', async ({ page }) => {
  await page.goto('/book');

  const calendar = page.getByRole('region', { name: 'Календарь' });
  // The previous test uses the first day, so book on another one.
  const day = calendar.getByRole('button', { name: /свободно слотов/, disabled: false }).nth(1);
  await day.click();
  await page.getByRole('button', { name: '10:00 - 10:30 Свободно' }).click();
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('textbox', { name: 'Имя' }).fill('Анна');
  await page.getByRole('textbox', { name: 'Email' }).fill('anna@example.com');
  await page.getByRole('button', { name: 'Подтвердить запись' }).click();
  await expect(page.getByText('Бронь подтверждена. До встречи!')).toBeVisible();

  await page.reload();
  await day.click();

  await expect(page.getByRole('button', { name: '10:00 - 10:30 Занято' })).toBeDisabled();
  await expect(day).toContainText('17 св.');
});

test('owner cancels a booking, and its slot becomes free again', async ({ page }) => {
  await page.goto('/book');

  const calendar = page.getByRole('region', { name: 'Календарь' });
  // The previous tests use the first two days.
  const day = calendar.getByRole('button', { name: /свободно слотов/, disabled: false }).nth(2);
  await day.click();
  await page.getByRole('button', { name: '11:00 - 11:30 Свободно' }).click();
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('textbox', { name: 'Имя' }).fill('Борис');
  await page.getByRole('textbox', { name: 'Email' }).fill('boris@example.com');
  await page.getByRole('textbox', { name: 'Комментарий' }).fill('Обсудить проект');
  await page.getByRole('button', { name: 'Подтвердить запись' }).click();
  await expect(page.getByText('Бронь подтверждена. До встречи!')).toBeVisible();

  await page.getByRole('link', { name: 'Предстоящие события' }).click();
  await page.getByLabel('Пароль').fill(process.env.OWNER_PASSWORD!);
  await page.getByRole('button', { name: 'Войти' }).click();

  const booking = page.getByRole('listitem').filter({ hasText: 'boris@example.com' });
  await expect(booking).toContainText('Борис');
  await expect(booking).toContainText('11:00 - 11:30');
  await expect(booking).toContainText('Обсудить проект');
  await booking.getByRole('button', { name: 'Отменить' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Да, отменить' }).click();
  await expect(booking).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Выйти' })).toBeVisible();
  await expect(page.getByText('Загружаем события…')).toHaveCount(0);
  await expect(booking).toHaveCount(0);

  await page.getByRole('link', { name: 'Записаться' }).click();
  await day.click();
  await expect(page.getByRole('button', { name: '11:00 - 11:30 Свободно' })).toBeEnabled();
  await expect(day).toContainText('18 св.');
});

test('booking columns are stacked on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/book');

  const boxes = [];
  for (const name of ['Информация', 'Календарь', 'Статус слотов']) {
    const region = page.getByRole('region', { name });
    await expect(region).toBeVisible();
    boxes.push((await region.boundingBox())!);
  }

  const [information, calendar, slots] = boxes;
  expect(calendar!.y).toBeGreaterThanOrEqual(information!.y + information!.height);
  expect(slots!.y).toBeGreaterThanOrEqual(calendar!.y + calendar!.height);
  expect(await page.evaluate('document.documentElement.scrollWidth')).toBe(360);
});

test('unknown client route opens the 404 page directly', async ({ page }) => {
  await page.goto('/unknown/page');

  await expect(page.getByRole('heading', { name: 'Страница не найдена' })).toBeVisible();
  await page.getByRole('link', { name: 'На главную' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Календарь звонков' })).toBeVisible();
});
