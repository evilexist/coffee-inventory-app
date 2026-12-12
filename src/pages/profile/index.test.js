describe('pages/profile/index', () => {
  let page;

  beforeAll(async () => {
    page = await program.reLaunch('/pages/profile/index');
    await page.waitFor(500);
  });

  it('should render profile page container', async () => {
    const root = await page.$('.page');
    expect(root).toBeTruthy();
  });

  it('should render avatar and identity card', async () => {
    const avatar = await page.$('.avatar');
    const identity = await page.$('.identity');
    expect(avatar).toBeTruthy();
    expect(identity).toBeTruthy();
  });

  it('should render data menu and logout button', async () => {
    const menuRows = await page.$$('.menu-row');
    const logout = await page.$('.logout-btn');
    expect(menuRows.length).toBeGreaterThan(0);
    expect(logout).toBeTruthy();
  });

  it('should render version caption', async () => {
    const version = await page.$('.version');
    expect(version).toBeTruthy();
  });
});
