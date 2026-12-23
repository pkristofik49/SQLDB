import { test, expect } from './fixtures';

test('bottom status shows real user and metadata SQL with full text and binds in both languages',async({page})=>{
  await page.setViewportSize({width:1440,height:1000});await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const field=page.locator('.query-activity');
  await expect(field.locator('.query-activity-label')).toHaveText('Poslední SQL');
  await expect(field.locator('.query-activity-source')).toHaveText('Uživatelský dotaz');
  await expect(field.locator('code')).toContainText('FROM customers');
  await page.getByRole('button',{name:'Obnovit objekty',exact:true}).click();
  await expect(field.locator('code')).toContainText('sqlite_schema');
  await expect(field.locator('.query-activity-source')).toHaveText('Interní SQL');
  await page.getByRole('button',{name:'customers',exact:true}).click();
  await expect(field.locator('code')).toContainText('pragma_table_xinfo');
  await field.getByRole('button',{name:'Detail SQL příkazu',exact:true}).click();
  const dialog=page.getByRole('dialog');await expect(dialog.locator('.activity-detail-code')).toHaveText('SELECT * FROM pragma_table_xinfo(?)');
  await expect(dialog.locator('.activity-detail-bindings')).toContainText('customers');
  await page.getByRole('button',{name:'Zavřít',exact:true}).click();
  await page.getByRole('combobox',{name:'Jazyk',exact:true}).selectOption('en');
  await expect(field.locator('.query-activity-source')).toHaveText('Internal SQL');
  await expect(field.locator('.query-activity-label')).toHaveText('Last SQL');
  await page.getByRole('button',{name:'Close object',exact:true}).click();
  await page.setViewportSize({width:1280,height:720});
  const box=await field.boundingBox();expect(box.y+box.height).toBeLessThanOrEqual(720);
  const footer=await page.locator('.statusbar').boundingBox();expect(footer.y+footer.height).toBeLessThanOrEqual(720);
  await page.screenshot({path:'test-results/activity-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Hide sidebar',exact:true}).click();
  await page.getByRole('button',{name:'Light mode',exact:true}).click();
  await expect(field).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const mobile=await field.boundingBox();expect(mobile.y+mobile.height).toBeLessThanOrEqual(844);
  await page.screenshot({path:'test-results/activity-mobile.png',fullPage:true});
});

test('a native SQLite query remains visible while executing and status clears after cancellation',async({page})=>{
  await page.goto('/');await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const field=page.locator('.query-activity');await expect(field.locator('.query-activity-label')).toHaveText('Poslední SQL');
  const sql='WITH RECURSIVE live_status(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM live_status) SELECT sum(n) FROM live_status;';
  await page.getByRole('textbox',{name:'SQL editor',exact:true}).fill(sql);
  await page.getByRole('textbox',{name:'SQL editor',exact:true}).press('F8');
  await expect(field.locator('.query-activity-label')).toHaveText('Právě běží');
  await expect(field.locator('code')).toHaveText(sql);
  await expect(field.locator('.query-activity-source')).toHaveText('Uživatelský dotaz');
  await expect.poll(async()=>Number((await field.locator('.query-activity-duration').innerText()).replace(/\D/g,''))).toBeGreaterThan(0);
  await page.getByRole('button',{name:'Ukončit připojení',exact:true}).click();
  await expect(field.locator('code')).toHaveText('Žádný SQL příkaz právě neběží.');
  await expect(field.locator('.query-activity-label')).toHaveText('Připraveno');
});
