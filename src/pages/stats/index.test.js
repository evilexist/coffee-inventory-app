describe('pages/stats/index', () => {
  let page;

  beforeAll(async () => {
    page = await program.reLaunch('/pages/stats/index');
    await page.waitFor(500);
  });

  it('should render stats page container', async () => {
    const root = await page.$('.page');
    expect(root).toBeTruthy();
  });

  it('should render page header', async () => {
    const header = await page.$('.header');
    expect(header).toBeTruthy();
  });

  it('should render unified overview bar or a loading/error state', async () => {
    const overview = await page.$('.overview-bar');
    const state = await page.$('.state-card');
    expect(Boolean(overview) || Boolean(state)).toBe(true);
  });
});
