import { expect, test } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { start, today } from './helper.ts'
test('まとめるは、直前に書いた文のブロックから', async () => {
  const l = (n: number, h: string) => `<time datetime="${today}T${h}:00"></time>文${n}`
  const r = await start({ size: [1280, 800], seed: (v) => writeFileSync(join(v, `${today}.md`), ['---', `created: ${today}`, '---', `# ${today}`, '', '# ジャーナル', '', '<a id="1"></a>', l(1, '09:00'), '', '<a id="2"></a>', l(2, '09:10'), l(3, '11:00'), '', '<a id="3"></a>', l(4, '10:00'), ''].join('\n')) })
  await r.page.getByRole('button', { name: 'まとめる', exact: true }).click()
  await expect(r.page.locator('.sum .at')).toContainText('2 / ')
  await expect(r.page.locator('.sum')).toContainText('文3')
  await r.app.close()
})
