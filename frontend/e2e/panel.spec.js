import { expect, test } from '@playwright/test'
import { createMockBackend, PKG_VERSION } from './mockApi'

/** 왼쪽 주 메뉴 (화면 위 같은 묶음 메뉴와 구분) */
const menu = (page) => page.getByRole('navigation', { name: /주 메뉴|Main menu/ }).first()

/** 패널의 확인·입력 팝업에 자동으로 "확인" (이름 입력이 필요한 삭제는 그 이름을 넣음) */
async function acceptPopups(page, promptValue = '') {
  await page.addLocatorHandler(
    page.getByRole('alertdialog'),
    async (dlg) => {
      const req = dlg.locator('#dlg-require')
      if (await req.count()) await req.fill((await req.getAttribute('placeholder')) ?? '')
      else {
        const input = dlg.locator('input')
        if ((await input.count()) && !(await input.inputValue())) await input.fill(promptValue)
      }
      await dlg.locator('button[type=submit]').click()
    },
    { noWaitAfter: true, times: 50 },
  )
}

test('최초 설정 → 대시보드 실시간 지표', async ({ page }) => {
  const backend = createMockBackend({ needsSetup: true })
  await backend.install(page)
  await page.goto('/')

  await expect(page.getByRole('heading', { name: '초기 설정' })).toBeVisible()
  await page.getByLabel('이메일').fill('Admin@Example.com')
  await page.getByLabel('비밀번호', { exact: true }).fill('short')
  await page.getByLabel('비밀번호 확인').fill('short')
  // HTML minLength 검증을 우회해 서버 오류 메시지도 확인
  await page.locator('form').evaluate((f) => f.setAttribute('novalidate', ''))
  await page.getByRole('button', { name: '관리자 계정 만들기' }).click()
  await expect(page.getByRole('alert')).toContainText('10자 이상')

  await page.getByLabel('비밀번호', { exact: true }).fill('correct-horse-1')
  await page.getByLabel('비밀번호 확인').fill('correct-horse-1')
  await page.getByRole('button', { name: '관리자 계정 만들기' }).click()

  await expect(page.getByRole('heading', { name: '대시보드' })).toBeVisible()
  await expect(page.getByText('DRY-RUN 모드')).toBeVisible()
  await expect(page.getByTestId('cpu-value')).toHaveText('23.5%')
  await expect(page.getByRole('switch', { name: /자동 갱신/ })).toBeVisible()
  await expect(page.getByText('실시간 스트림 (2초 갱신)')).toBeVisible()
  // 모니터링 그래프 4개 + 가동 시간 (부팅 시각으로 계산)
  for (const name of ['CPU 사용률', '메모리 사용률', '디스크 사용률', 'Load Average']) await expect(page.getByRole('img', { name })).toBeVisible()
  await expect(page.getByText('/ (371 GB)')).toBeVisible()
  await expect(page.getByText('6 CPU').first()).toBeVisible()
  await expect(page.getByTestId('uptime-value')).toHaveText('3일 4시간 5분')
  await page.getByRole('region', { name: '모니터링', exact: true }).getByLabel('기간').selectOption('24h')
  await expect(page.getByRole('img', { name: 'CPU 사용률' }).locator('circle')).toHaveCount(0) // 점이 많으면 선만
})

test('로그인 실패 → 성공', async ({ page }) => {
  await createMockBackend().install(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '로그인' })).toBeVisible()
  await page.getByLabel('이메일').fill('admin@example.com')
  await page.getByLabel('비밀번호').fill('wrong-password')
  await page.getByRole('button', { name: '로그인' }).click()
  await expect(page.getByRole('alert')).toContainText('올바르지 않습니다')
  await page.getByLabel('비밀번호').fill('correct-horse-1')
  await page.getByRole('button', { name: '로그인' }).click()
  await expect(page.getByRole('heading', { name: '대시보드' })).toBeVisible()
})

async function loginAs(page, backend) {
  backend.db.loggedIn = true // 리프레시 쿠키가 있는 상태로 시작
  await backend.install(page)
}

test('프로젝트 → Rust 앱 생성 → 배포 실시간 로그 → 롤백 대상 표시', async ({ page }) => {
  const backend = createMockBackend()
  await loginAs(page, backend)
  await page.goto('/projects')

  await page.getByRole('button', { name: '첫 프로젝트 만들기' }).click()
  await page.getByLabel('이름').fill('Example')
  await page.getByLabel('설명').fill('메인 서비스')
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page.getByRole('heading', { name: 'Example' })).toBeVisible()

  await page.getByRole('button', { name: '+ 새 앱' }).click()
  const dialog = page.getByRole('dialog', { name: '새 앱' })
  await expect(dialog.getByRole('radio', { name: /^Rust/ })).toHaveAttribute('aria-checked', 'true')
  await dialog.getByLabel('이름', { exact: true }).fill('Example API')
  await expect(dialog.getByLabel('Slug')).toHaveValue('example-api')
  await dialog.getByLabel('Git 저장소').fill('ssh://git@192.0.2.10:2222/team/backend.git')
  await dialog.getByLabel('바이너리 이름').fill('hello-api')
  // 같은 저장소의 React 프런트엔드 → npm 빌드
  await expect(dialog.getByLabel('빌드 결과 폴더')).toHaveCount(0)
  await dialog.getByLabel('프런트엔드 폴더').fill('frontend')
  await expect(dialog.getByText('프로그램에서 frontend/dist 경로로 읽으면 됩니다')).toBeVisible()
  await dialog.getByLabel('도메인').fill('api.example.com')
  await dialog.getByLabel('헬스체크 경로').fill('/api/health')
  await dialog.getByRole('button', { name: '앱 만들기' }).click()

  await expect(page.getByRole('heading', { name: /Example API/ })).toBeVisible()
  await expect(page.getByText('127.0.0.1:8100')).toBeVisible()
  expect(backend.db.apps.find((a) => a.name === 'Example API')).toMatchObject({ frontend_dir: 'frontend', output_dir: 'dist' })
  await expect(page.getByText('아직 배포가 없습니다')).toBeVisible()

  // 배포를 눌러도 앱 화면에 머물고, 배포 탭 아래에서 실시간 로그를 봄
  await page.getByRole('button', { name: '배포', exact: true }).click()
  const panel = page.getByRole('region', { name: /배포 #\d+ 로그/ })
  await expect(panel).toBeVisible()
  const log = panel.getByTestId('log-viewer')
  await expect(log).toContainText('✔ 배포 완료')
  await expect(log).toContainText('Compiling hello-api')
  // seq 중복 제거: "▶ 소스 가져오기"는 한 번만
  await expect(log.getByText('▶ 소스 가져오기')).toHaveCount(1)
  await expect(panel.getByText('성공')).toBeVisible()
  await expect(page.getByRole('cell', { name: /현재/ })).toBeVisible()

  // 다른 탭에 있다가도 "배포 로그" 버튼으로 바로 돌아옴
  await page.getByRole('tab', { name: '환경변수' }).click()
  await page.getByRole('button', { name: '배포 로그' }).click()
  await expect(page.getByRole('region', { name: /배포 #\d+ 로그/ }).getByTestId('log-viewer')).toContainText('✔ 배포 완료')
  // 전체 화면으로 보기
  await page.getByRole('link', { name: '전체 화면 ↗' }).click()
  await expect(page.getByRole('heading', { name: /배포 #\d+/ })).toBeVisible()
  await page.getByRole('link', { name: '앱으로' }).click()

  // 서비스 중지 → systemd 상태가 바로 "멈춤" 으로, 시작 버튼으로 바뀜
  await expect(page.getByTestId('systemd-state')).toContainText('실행 중')
  await page.getByRole('button', { name: '■' }).click()
  await expect(page.getByTestId('systemd-state')).toContainText('멈춤')
  await page.getByRole('button', { name: '▶' }).click()
  await expect(page.getByTestId('systemd-state')).toContainText('실행 중')
})

test('환경변수 .env 붙여넣기·저장 + Deploy key·Webhook', async ({ page }) => {
  const backend = createMockBackend()
  backend.db.projects.push({ id: 1, name: 'P', description: '', created_at: '', updated_at: '' })
  backend.db.apps.push({
    id: 2,
    project_id: 1,
    name: 'Front',
    slug: 'front',
    kind: 'static',
    git_url: 'https://github.com/a/b.git',
    git_branch: 'main',
    root_dir: '',
    build_cmd: null,
    start_cmd: null,
    binary_name: null,
    output_dir: 'dist',
    port: null,
    api_proxy_port: 8100,
    domains: 'example.com www.example.com',
    health_path: '/',
    status: 'idle',
    current_commit: null,
    current_release: null,
    source: 'git',
    ssl_mode: 'none',
  })
  backend.db.env[2] = []
  backend.db.seq = 10
  await loginAs(page, backend)
  await page.goto('/apps/2')

  await page.getByRole('tab', { name: '환경변수' }).click()
  await page.getByRole('button', { name: '.env 붙여넣기' }).click()
  await page.getByLabel('.env 내용').fill('# comment\nexport VITE_API_URL="/api"\nVITE_TITLE=베리픽\n')
  await page.getByRole('button', { name: '가져오기' }).click()
  await expect(page.getByLabel('키 1')).toHaveValue('VITE_API_URL')
  await expect(page.getByLabel('값 1')).toHaveAttribute('type', 'password')
  await page.getByRole('button', { name: '값 보기' }).click()
  await expect(page.getByLabel('값 2')).toHaveValue('베리픽')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page.getByText('환경변수 저장됨')).toBeVisible()
  expect(backend.db.env[2].map((v) => v.key)).toEqual(['VITE_API_URL', 'VITE_TITLE'])

  await page.getByRole('tab', { name: 'Git · 웹훅' }).click()
  await expect(page.getByLabel('Webhook URL')).toHaveValue(/\/api\/hooks\/front$/)
  await page.getByRole('button', { name: 'Deploy key 만들기' }).click()
  await expect(page.getByText('ssh-ed25519 AAAAC3NzaTEST rpanel-front')).toBeVisible()
})

function seededBackend() {
  const backend = createMockBackend()
  backend.db.projects.push({ id: 1, name: 'Example', description: '', created_at: '', updated_at: '' })
  backend.db.apps.push({
    id: 2,
    project_id: 1,
    name: 'Example API',
    slug: 'example-api',
    kind: 'rust',
    git_url: 'ssh://git@192.0.2.10:2222/b/api.git',
    git_branch: 'main',
    root_dir: '',
    build_cmd: null,
    start_cmd: null,
    binary_name: 'example-api',
    output_dir: 'dist',
    port: 8100,
    api_proxy_port: null,
    domains: 'api.example.com www.api.example.com',
    health_path: '/api/health',
    status: 'running',
    current_commit: 'abc12345',
    current_release: 9,
    redis_db: null,
    backup_schedule: 'off',
    backup_keep: 7,
    source: 'git',
    ssl_mode: 'none',
  })
  backend.db.env[2] = [{ key: 'RUST_LOG', value: 'info' }]
  backend.db.seq = 20
  backend.db.loggedIn = true
  return backend
}

test('데이터베이스·Redis 생성 → 환경변수에 자동 주입 표시 → 전역 목록', async ({ page }) => {
  const backend = seededBackend()
  await backend.install(page)
  await page.goto('/apps/2')
  await page.getByRole('tab', { name: '데이터베이스' }).click()
  await page.getByRole('button', { name: '+ 데이터베이스' }).click()
  await expect(page.getByLabel('DB 이름', { exact: true })).toHaveValue('example_api')
  await page.getByRole('button', { name: '만들기' }).click()
  await expect(page.getByText('데이터베이스 example_api 생성됨')).toBeVisible()
  // 비밀번호는 기본 마스킹
  await expect(page.getByText('mysql://example_api:••••••@127.0.0.1:3306/example_api')).toBeVisible()
  await page.getByRole('button', { name: 'Redis 배정' }).click()
  await expect(page.getByText('DB 4')).toBeVisible()

  await page.getByRole('tab', { name: '환경변수' }).click()
  await expect(page.getByText('패널이 자동 주입')).toBeVisible()
  await expect(page.getByText('MariaDB · example_api')).toBeVisible()
  await expect(page.getByText('Redis · DB 4')).toBeVisible()

  await menu(page).getByRole('link', { name: 'MariaDB' }).click()
  await expect(page.getByRole('cell', { name: 'example_api' }).first()).toBeVisible()
})

test('백업 → 목록, 크론 등록(잘못된 일정 거부), 사이트·Nginx 로그 통계', async ({ page }) => {
  const backend = seededBackend()
  backend.db.dbs.push({ id: 30, app_id: 2, name: 'example_api', username: 'example_api', env_key: 'DATABASE_URL', created_at: '' })
  await backend.install(page)
  await page.goto('/apps/2')

  await page.getByRole('tab', { name: '백업' }).click()
  await page.getByRole('button', { name: '지금 백업' }).click()
  await expect(page.getByText('20.0 KB')).toBeVisible()
  // 이 앱의 백업 예약 추가 (대상은 이 앱으로 고정)
  await page.getByRole('button', { name: '+ 예약 추가' }).click()
  const jobDlg = page.getByRole('dialog', { name: '백업 예약 추가' })
  await expect(jobDlg.getByLabel('앱', { exact: true })).toHaveValue('2')
  await jobDlg.getByLabel('보관 개수').fill('5')
  await jobDlg.getByRole('button', { name: '추가' }).click()
  await expect(page.getByText('예약을 추가했습니다')).toBeVisible()
  await expect(page.getByText(/매일 03:00 · 5개 보관/)).toBeVisible()

  await page.getByRole('tab', { name: '크론' }).click()
  await page.getByRole('button', { name: '+ 작업' }).click()
  await page.getByLabel('이름').fill('세션 정리')
  await page.getByRole('button', { name: '5분마다' }).click()
  await expect(page.getByText('다음 실행: Wed 2026-10-14 03:00:00 KST')).toBeVisible()
  await page.getByLabel('일정 (systemd OnCalendar)').fill('daily; rm -rf /')
  await page.getByLabel('명령').fill('./example-api --task cleanup')
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page.getByRole('alert')).toContainText('일정 형식')
  await page.getByLabel('일정 (systemd OnCalendar)').fill('*:0/5')
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page.getByText('크론 작업을 등록했습니다')).toBeVisible()
  await expect(page.getByText('$ ./example-api --task cleanup')).toBeVisible()

  await page.getByRole('tab', { name: 'Nginx 로그' }).click()
  await expect(page.getByTestId('stat-2xx')).toHaveText('3')
  await expect(page.getByTestId('stat-5xx')).toHaveText('1')

  await menu(page).getByRole('link', { name: '사이트' }).click()
  await expect(page.getByText('응답 이상 1개')).toBeVisible()
  await expect(page.getByRole('cell', { name: /^200/ })).toBeVisible()

  await menu(page).getByRole('link', { name: '백업' }).click()
  await expect(page.getByRole('heading', { name: '백업', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Example API' }).first()).toBeVisible()
})

test('Rust 사이트 만들기 → 접속 정보 → 실행 파일 업로드·편집 → SSL 인증서', async ({ page }) => {
  const backend = createMockBackend()
  backend.db.loggedIn = true
  await backend.install(page)
  await page.goto('/sites')
  await page.getByRole('button', { name: '첫 사이트 만들기' }).click()
  const dialog = page.getByRole('dialog', { name: '사이트 추가' })
  await expect(dialog.getByRole('radio', { name: /^Rust/ })).toHaveAttribute('aria-checked', 'true')
  await expect(dialog.getByRole('radio', { name: /PHP/ })).toHaveCount(0)
  await dialog.getByLabel('도메인').fill('Shop.example.com www.shop.example.com')
  await expect(dialog.getByTestId('site-summary')).toContainText('shop')
  await dialog.getByText('고급 설정 (선택)').click()
  await expect(dialog.getByLabel('사이트 유저')).toHaveValue('shop')
  await expect(dialog.getByLabel('시작 명령')).toHaveValue('./app')
  await dialog.getByRole('button', { name: '사이트 만들기' }).click()

  const done = page.getByRole('dialog', { name: '사이트를 만들었습니다' })
  await expect(done.getByTestId('generated-password')).toHaveText('Gen3ratedPassw0rd')
  await expect(done.getByText('/home/shop/htdocs/shop.example.com')).toBeVisible()
  await expect(done.getByTestId('rust-next')).toContainText('cargo build --release')
  await done.getByRole('button', { name: '사이트로 이동' }).click()

  // 파일 관리자가 기본 탭
  await expect(page.getByRole('tab', { name: '파일' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('button', { name: '적용', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: '서비스 로그' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'PHP', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '· README.txt', exact: true }).click()
  const editor = page.getByLabel('파일 내용')
  await expect(editor).toHaveValue('cargo build --release')
  await editor.fill('PORT 로 실행')
  await editor.press('Control+s')
  await expect(page.getByText('저장했습니다')).toBeVisible()
  expect(backend.db.files[Object.keys(backend.db.files)[0]]['htdocs/shop.example.com']['README.txt']).toBe('PORT 로 실행')
  await page.getByRole('button', { name: '닫기' }).click()

  // 빌드한 실행 파일 업로드
  await page.getByLabel('파일 업로드').setInputFiles({ name: 'app', mimeType: 'application/octet-stream', buffer: Buffer.from([0x7f, 0x45, 0x4c, 0x46]) })
  await expect(page.getByRole('button', { name: '· app', exact: true })).toBeVisible()

  // SSL: 잘못된 PEM → 오류, 올바른 PEM → 상태 표시
  await page.getByRole('tab', { name: 'SSL' }).click()
  await expect(page.getByText('HTTPS 없음')).toBeVisible()
  await page.getByRole('button', { name: '인증서 붙여넣기' }).click()
  await page.getByLabel('인증서 (체인 포함)').fill('-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----')
  await page.getByLabel('개인키').fill('-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----')
  await page.getByRole('button', { name: '설치' }).click()
  await expect(page.getByText('직접 올린 인증서')).toBeVisible()
  await expect(page.getByText('Jan 14 00:00:00 2027 GMT')).toBeVisible()

  // 사이트 계정: 기본 계정 + 추가 계정 만들기 → 잠금 → 비밀번호 → 삭제
  await acceptPopups(page)
  await page.getByRole('tab', { name: '사이트 계정' }).click()
  const accounts = page.getByRole('table', { name: '사이트 계정 목록' })
  await expect(accounts.getByText('shop', { exact: true })).toBeVisible()
  await expect(accounts.getByRole('button', { name: 'shop 계정 삭제' })).toHaveCount(0)
  await page.getByRole('button', { name: '+ 계정 추가' }).click()
  const acc = page.getByRole('dialog', { name: '사이트 계정 추가' })
  await acc.getByLabel('계정 이름').fill('shop-dev')
  await acc.getByLabel('메모 (선택)').fill('외주 디자이너')
  await acc.getByRole('button', { name: '계정 만들기' }).click()
  await expect(page.getByTestId('account-password')).toHaveText('AutoGen3rated-pw-01')
  await page.getByRole('button', { name: '확인' }).click()
  const row = accounts.getByRole('row', { name: /shop-dev/ })
  await expect(row.getByText('SFTP 전용')).toBeVisible()
  await row.getByRole('button', { name: '잠금', exact: true }).click()
  await expect(row.getByRole('button', { name: '잠금 해제' })).toBeVisible()
  await row.getByRole('button', { name: '수정' }).click()
  const ed = page.getByRole('dialog', { name: '계정 shop-dev 수정' })
  await ed.getByRole('radio', { name: /SSH \+ SFTP/ }).click()
  await ed.getByRole('button', { name: '저장' }).click()
  await expect(row.getByText('SSH + SFTP')).toBeVisible()
  await row.getByRole('button', { name: '비밀번호' }).click()
  await expect(page.getByTestId('account-password')).toHaveText('AutoGen3rated-pw-02')
  await page.getByRole('button', { name: '확인' }).click()
  await accounts.getByRole('button', { name: 'shop-dev 계정 삭제' }).click()
  await expect(accounts.getByText('shop-dev')).toHaveCount(0)

  // 설정: 시작 명령
  await page.getByRole('tab', { name: '설정' }).click()
  await expect(page.getByLabel('시작 명령')).toHaveValue('./app')
})

test('DB·Redis 계정 추가·삭제, 백업 예약 추가·수정·실행·삭제', async ({ page }) => {
  const backend = seededBackend()
  await backend.install(page)
  await acceptPopups(page)
  await page.goto('/mariadb')

  // 앱에 연결하지 않은 DB 만들기 → 접속 정보 창
  await page.getByRole('button', { name: '+ 데이터베이스' }).first().click()
  const create = page.getByRole('dialog', { name: '데이터베이스 만들기' })
  await create.getByLabel('DB 이름').fill('shop')
  // 비밀번호: 기본은 자동 생성, "직접 입력" 을 고르면 규칙에 맞아야 만들 수 있음
  await expect(create.getByRole('radio', { name: '자동 생성 (추천)' })).toBeChecked()
  await create.getByRole('radio', { name: '직접 입력' }).check()
  await page.keyboard.type('short')
  await expect(create.getByLabel('비밀번호')).toHaveValue('short')
  await expect(create.getByRole('button', { name: '만들기' })).toBeDisabled()
  await create.getByLabel('비밀번호').fill('My_shop-pass.12')
  await create.getByRole('button', { name: '만들기' }).click()
  const cred = page.getByRole('dialog', { name: 'shop 접속 정보' })
  await expect(cred.getByText('mysql://shop:••••••@127.0.0.1:3306/shop')).toBeVisible()
  await expect(cred.getByTestId('new-password')).toHaveText('My_shop-pass.12')
  await cred.getByRole('button', { name: '확인' }).click()
  expect(backend.db.dbs.find((d) => d.name === 'shop').password).toBe('My_shop-pass.12')
  const card = page.getByTestId('db-shop')
  await expect(card.getByText('앱에 연결 안 됨')).toBeVisible()

  // 읽기 전용 계정 추가 → 새 비밀번호 표시 → 목록에 2개
  await card.getByRole('button', { name: '+ 계정' }).click()
  const form = page.getByRole('form', { name: 'shop 계정 추가' })
  await form.getByLabel('계정 이름').fill('shop_ro')
  await form.getByLabel('권한').selectOption('read')
  await form.getByRole('radio', { name: '직접 입력' }).check()
  await form.getByLabel('비밀번호').fill('Report_pass_2026')
  await form.getByRole('button', { name: '계정 만들기' }).click()
  await expect(page.getByTestId('new-password')).toHaveText('Report_pass_2026')
  await page.getByRole('button', { name: '확인' }).click()
  await expect(card.getByRole('cell', { name: '읽기 전용' })).toBeVisible()
  // 같은 이름은 거부
  await card.getByRole('button', { name: '+ 계정' }).click()
  await form.getByLabel('계정 이름').fill('shop_ro')
  await form.getByRole('button', { name: '계정 만들기' }).click()
  await expect(form.getByRole('alert')).toContainText('이미 있습니다')
  await form.getByRole('button', { name: '취소' }).click()

  // 관리: 기본 계정 비밀번호를 직접 정한 값으로 바꾸기
  await card.getByRole('row').filter({ hasText: '기본' }).getByRole('button', { name: '비밀번호 변경' }).click()
  const pwd = page.getByRole('dialog', { name: 'shop 비밀번호 변경' })
  await pwd.getByRole('radio', { name: '직접 입력' }).check()
  await pwd.getByLabel('비밀번호').fill('bad pw')
  await expect(pwd.getByTestId('pw-change-submit')).toBeDisabled()
  await pwd.getByLabel('비밀번호').fill('Changed_pass-99')
  await pwd.getByTestId('pw-change-submit').click()
  await expect(page.getByRole('dialog', { name: 'shop 새 비밀번호' }).getByTestId('new-password')).toHaveText('Changed_pass-99')
  await page.getByRole('button', { name: '확인' }).click()
  // 자동 생성으로 바꾸기 (추가 계정)
  await card.getByRole('row').filter({ hasText: 'shop_ro' }).getByRole('button', { name: '비밀번호 변경' }).click()
  const pwd2 = page.getByRole('dialog', { name: 'shop_ro 비밀번호 변경' })
  await expect(pwd2.getByRole('radio', { name: '자동 생성 (추천)' })).toBeChecked()
  await pwd2.getByTestId('pw-change-submit').click()
  await expect(page.getByRole('dialog', { name: 'shop_ro 새 비밀번호' }).getByTestId('new-password')).toHaveText(/^Gen/)
  await page.getByRole('button', { name: '확인' }).click()

  // 앱에 연결
  await card.getByRole('button', { name: '앱 연결' }).click()
  const link = page.getByRole('dialog', { name: 'shop 앱 연결' })
  await link.getByLabel('앱').selectOption('2')
  await link.getByLabel('환경변수 이름').fill('SHOP_DB_URL')
  await link.getByRole('button', { name: '저장' }).click()
  await expect(card.getByRole('link', { name: 'Example API' })).toBeVisible()
  await expect(card.getByText('SHOP_DB_URL')).toBeVisible()

  // 계정 삭제
  await card.getByRole('button', { name: 'shop_ro 계정 삭제' }).click()
  await expect(card.getByText('shop_ro')).toHaveCount(0)

  // Redis 계정: 만들기 → 수정 → 삭제 (Redis 메뉴)
  await menu(page).getByRole('link', { name: 'Redis' }).click()
  await page.getByRole('button', { name: '+ Redis 계정' }).click()
  const rdlg = page.getByRole('dialog', { name: 'Redis 계정 만들기' })
  await rdlg.getByLabel('계정 이름').fill('sessions')
  await rdlg.getByLabel('읽기 전용').check()
  await rdlg.getByRole('button', { name: '만들기' }).click()
  await expect(page.getByRole('dialog', { name: 'sessions 접속 정보' }).getByText(/redis:\/\/sessions:••••••@127.0.0.1:6379\/0/)).toBeVisible()
  await page.getByRole('button', { name: '확인' }).click()
  const rlist = page.getByRole('table', { name: 'Redis 계정 목록' })
  await expect(rlist.getByText('sessions:*')).toBeVisible()
  await expect(rlist.getByText('읽기 전용')).toBeVisible()
  await rlist.getByRole('button', { name: '수정' }).click()
  const edit = page.getByRole('dialog', { name: 'Redis 계정 sessions' })
  await edit.getByLabel('쓸 수 있는 키').fill('sess:*')
  await edit.getByLabel('읽기 전용').uncheck()
  await edit.getByRole('button', { name: '저장' }).click()
  await expect(rlist.getByText('sess:*')).toBeVisible()
  await expect(rlist.getByText('읽기·쓰기')).toBeVisible()
  await rlist.getByRole('button', { name: 'Redis 계정 sessions 삭제' }).click()
  await expect(page.getByText('만든 Redis 계정이 없습니다.')).toBeVisible()

  // 백업 예약: 전체 · 매주 일요일 04:30 → 수정 → 지금 실행 → 끄기 → 삭제(파일 포함)
  await menu(page).getByRole('link', { name: '백업' }).click()
  await page.getByRole('button', { name: '+ 예약 추가' }).click()
  const jd = page.getByRole('dialog', { name: '백업 예약 추가' })
  await expect(jd.getByLabel('백업할 대상')).toHaveValue('all')
  await jd.getByLabel('주기').selectOption('weekly')
  await jd.getByLabel('요일').selectOption('0')
  await jd.getByLabel('시', { exact: true }).selectOption('4')
  await jd.getByLabel('분', { exact: true }).selectOption('30')
  await expect(jd.getByText(/매주 일요일 04:30/)).toBeVisible()
  await jd.getByRole('button', { name: '추가' }).click()
  const jobs = page.getByRole('list', { name: '백업 예약 목록' })
  await expect(jobs.getByText('전체 백업')).toBeVisible()
  await expect(jobs.getByText(/매주 일요일 04:30 · 7개 보관/)).toBeVisible()

  await jobs.getByRole('button', { name: '수정' }).click()
  const je = page.getByRole('dialog', { name: '백업 예약 수정' })
  await je.getByLabel('이름 (선택)').fill('주간 전체 백업')
  await je.getByLabel('보관 개수').fill('4')
  await je.getByRole('button', { name: '저장' }).click()
  await expect(jobs.getByText('주간 전체 백업')).toBeVisible()
  await expect(jobs.getByText(/4개 보관/)).toBeVisible()

  await jobs.getByRole('button', { name: '지금 실행' }).click()
  await expect(page.getByText('백업 1개를 시작했습니다')).toBeVisible()
  await expect(page.getByText('예약 · 주간 전체 백업')).toBeVisible()

  await jobs.getByRole('button', { name: '끄기' }).click()
  await expect(jobs.getByText('꺼짐', { exact: true })).toBeVisible()
  await expect(jobs.getByText('예약 꺼짐')).toBeVisible()

  await jobs.getByRole('button', { name: '삭제' }).click()
  await expect(page.getByText('백업 예약이 없습니다.', { exact: false })).toBeVisible()
  await page.reload()
  await expect(page.getByText('예약 · 주간 전체 백업')).toHaveCount(0)
})

test('관리자 추가·수정·삭제', async ({ page }) => {
  const backend = createMockBackend()
  backend.db.loggedIn = true
  await backend.install(page)
  await acceptPopups(page)
  await page.goto('/')
  await menu(page).getByRole('link', { name: '관리자' }).click()
  const list = page.getByRole('table', { name: '관리자 목록' })
  await expect(list.getByText('admin@example.com')).toBeVisible()
  await expect(list.getByRole('button', { name: 'admin@example.com 삭제' })).toHaveCount(0)

  await page.getByRole('button', { name: '+ 관리자 추가' }).click()
  const dlg = page.getByRole('dialog', { name: '관리자 추가' })
  await dlg.getByLabel('이메일 (로그인 아이디)').fill('ops@example.com')
  await dlg.getByRole('button', { name: '생성' }).click()
  await expect(dlg.getByLabel('비밀번호')).toHaveValue(/.{16}/)
  await dlg.getByRole('button', { name: '추가' }).click()
  await expect(page.getByText('관리자 ops@example.com 을(를) 추가했습니다')).toBeVisible()

  await list
    .getByRole('row', { name: /ops@example.com/ })
    .getByRole('button', { name: '수정' })
    .click()
  const ed = page.getByRole('dialog', { name: '관리자 수정' })
  await ed.getByLabel('이메일 (로그인 아이디)').fill('devops@example.com')
  await ed.getByRole('button', { name: '저장' }).click()
  await expect(list.getByText('devops@example.com')).toBeVisible()

  await list.getByRole('button', { name: 'devops@example.com 삭제' }).click()
  await expect(list.getByText('devops@example.com')).toHaveCount(0)

  // 설정에는 시스템 정보가 없고 대시보드에 있음
  await menu(page).getByRole('link', { name: '설정' }).click()
  await expect(page.getByRole('heading', { name: '내 비밀번호 변경' })).toBeVisible()
  await menu(page).getByRole('link', { name: '대시보드' }).click()
  await expect(page.getByText('Intel Xeon E5-2690', { exact: false }).first()).toBeVisible()
  // 대시보드 시스템 이벤트 · 스냅샷
  const ev = page.getByRole('region', { name: '서버 시스템 이벤트 및 오류 로그' })
  await expect(ev.getByText('Connection refused', { exact: false })).toBeVisible()
  await ev.getByRole('button', { name: /^오류/ }).click()
  await expect(ev.getByText('overcommit_memory', { exact: false })).toHaveCount(0)
  await page.getByRole('button', { name: '시스템 스냅샷' }).click()
  await expect(page.getByText('/usr/local/bin/rpanel', { exact: false })).toBeVisible()
})

test('테마 낮·밤 전환과 영어 전환', async ({ page }) => {
  const backend = createMockBackend()
  backend.db.loggedIn = true
  await backend.install(page)
  await page.goto('/settings')
  const html = page.locator('html')
  await page.getByRole('radiogroup', { name: '테마' }).first().getByRole('radio', { name: '낮' }).click()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await page.getByRole('radiogroup', { name: '테마' }).first().getByRole('radio', { name: '밤' }).click()
  await expect(html).toHaveAttribute('data-theme', 'dark')

  await page.getByRole('radiogroup', { name: '언어' }).getByRole('radio', { name: /English/ }).click()
  await expect(menu(page).getByRole('link', { name: 'Dashboard' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  await expect(html).toHaveAttribute('lang', 'en-US')
  // 새로 고쳐도 유지
  await page.reload()
  await expect(menu(page).getByRole('link', { name: 'Sites' })).toBeVisible()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await page.getByTestId('lang-picker').first().click()
  await page.getByRole('option', { name: /한국어/ }).click()
  await expect(menu(page).getByRole('link', { name: '사이트' })).toBeVisible()
})

test('Node.js · Java 사이트와 Git 앱 만들기, Java 런타임 설치', async ({ page }) => {
  const backend = seededBackend()
  await backend.install(page)
  await acceptPopups(page)

  // Node.js 사이트
  await page.goto('/sites')
  await page.getByRole('button', { name: /사이트 추가/ }).first().click()
  let dialog = page.getByRole('dialog', { name: '사이트 추가' })
  await dialog.getByLabel('도메인').fill('node.example.com')
  await dialog.getByRole('radio', { name: /^Node\.js/ }).click()
  await expect(dialog.getByTestId('site-summary')).toContainText('node server.js')
  await dialog.getByRole('button', { name: '사이트 만들기' }).click()
  let done = page.getByRole('dialog', { name: '사이트를 만들었습니다' })
  await expect(done.getByTestId('node-next')).toContainText('package.json')
  const nodeSite = backend.db.apps.find((a) => a.domains === 'node.example.com')
  expect(nodeSite.kind).toBe('node')
  expect(nodeSite.start_cmd).toBe('node server.js')
  await done.getByRole('button', { name: '닫기' }).first().click().catch(() => page.keyboard.press('Escape'))

  // Java 사이트
  await page.goto('/sites')
  await page.getByRole('button', { name: /사이트 추가/ }).first().click()
  dialog = page.getByRole('dialog', { name: '사이트 추가' })
  await dialog.getByLabel('도메인').fill('java.example.com')
  await dialog.getByRole('radio', { name: /^Java/ }).click()
  await dialog.getByText('고급 설정 (선택)').click()
  await expect(dialog.getByLabel('시작 명령')).toHaveValue('java $JAVA_OPTS App.java')
  await dialog.getByRole('button', { name: '사이트 만들기' }).click()
  done = page.getByRole('dialog', { name: '사이트를 만들었습니다' })
  await expect(done.getByTestId('java-next')).toContainText('java $JAVA_OPTS -jar app.jar')
  expect(backend.db.apps.find((a) => a.domains === 'java.example.com').kind).toBe('java')

  // Git Java 앱 (백엔드 → Java)
  await page.goto('/projects/1')
  await page.getByRole('button', { name: '+ 백엔드' }).first().click()
  const form = page.getByRole('dialog')
  await form.getByRole('radio', { name: /^Java/ }).click()
  await form.getByLabel('이름').fill('Spring API')
  await form.getByLabel('Git 저장소').fill('https://github.com/me/spring-api.git')
  await form.getByLabel('jar 파일').fill('build/libs/api.jar')
  await expect(form.getByLabel('시작 명령')).toHaveAttribute('placeholder', 'java $JAVA_OPTS -jar app.jar')
  await expect(form.getByLabel('프런트엔드 폴더')).toBeVisible()
  await form.getByRole('button', { name: /만들기|추가|저장/ }).last().click()
  await expect.poll(() => backend.db.apps.find((a) => a.name === 'Spring API')?.kind).toBe('java')
  expect(backend.db.apps.find((a) => a.name === 'Spring API').binary_name).toBe('build/libs/api.jar')

  // 런타임: Java 21 설치
  await page.goto('/runtimes')
  await expect(page.getByRole('tab', { name: '언어 (Rust · Python · Node.js · Java)' })).toBeVisible()
  const jv = page.getByRole('group', { name: 'Java 버전 고르기' })
  await jv.getByLabel('Java 버전').selectOption('21')
  await jv.getByRole('button', { name: '설치만' }).click()
  const jvRows = page.getByRole('table', { name: 'Java 설치된 버전' })
  await expect(jvRows.getByRole('row', { name: /21\.0/ }).getByText('사용 가능')).toBeVisible({ timeout: 10000 })

  // 빌드 도구: 서버에 없는 Maven → 3 설치하고 기본으로
  const mvRows = page.getByRole('table', { name: 'Maven 설치된 버전' })
  await expect(mvRows.getByText('서버에 없음')).toBeVisible()
  const mv = page.getByRole('group', { name: 'Maven 버전 고르기' })
  await mv.getByLabel('Maven 버전').selectOption('3')
  await mv.getByRole('button', { name: '설치하고 기본으로 변경' }).click()
  await expect(mvRows.getByRole('row', { name: /^3/ }).getByText('사용 가능')).toBeVisible({ timeout: 10000 })
  await expect(mvRows.getByRole('row', { name: /^3/ }).getByText('기본', { exact: true })).toBeVisible()
})

test('Docker 이미지 앱: 만들기 → 비공개 레지스트리 로그인 → DB 접속 안내 → 설정', async ({ page }) => {
  const backend = seededBackend()
  await backend.install(page)
  await page.goto('/projects/1')
  await page.getByRole('button', { name: '+ 백엔드' }).first().click()
  const form = page.getByRole('dialog')
  await form.getByRole('radio', { name: /^Docker/ }).click()
  await expect(form.getByLabel('Git 저장소')).toHaveCount(0)
  await expect(form.getByLabel('프런트엔드 폴더')).toHaveCount(0)
  await form.getByLabel('이름').fill('Shop Image')
  await form.getByLabel('이미지', { exact: true }).fill('ghcr.io/me/shop:latest')
  await form.getByLabel('컨테이너 포트').fill('3000')
  await form.getByLabel('데이터 폴더').fill('/data')
  await form.getByRole('button', { name: '앱 만들기' }).click()
  await expect.poll(() => backend.db.apps.find((a) => a.name === 'Shop Image')?.kind).toBe('docker')
  const app = backend.db.apps.find((a) => a.name === 'Shop Image')
  expect(app).toMatchObject({ image: 'ghcr.io/me/shop:latest', container_port: 3000, docker_volumes: '/data', docker_memory_mb: 0, docker_host_network: false })

  await page.goto(`/apps/${app.id}`)
  await expect(page.getByText('ghcr.io/me/shop:latest')).toBeVisible()
  await expect(page.getByRole('tab', { name: '크론' })).toHaveCount(0)

  // 레지스트리 로그인: 틀린 토큰 → 맞는 토큰 → 로그아웃
  await page.getByRole('tab', { name: '레지스트리 · 웹훅' }).click()
  await page.getByLabel('사용자 이름').fill('me')
  await page.getByLabel('비밀번호 또는 토큰').fill('wrong')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByText('ghcr.io 로그인 실패')).toBeVisible()
  await page.getByLabel('비밀번호 또는 토큰').fill('ghp_ok')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByTestId('registry-login')).toHaveText('ghcr.io · me')


  // DB 탭 안내 → 설정에서 서버 네트워크를 켜면 컨테이너 포트 칸이 없어지고 안내도 사라짐
  await page.getByRole('tab', { name: '데이터베이스' }).click()
  await expect(page.getByTestId('docker-db-warning')).toBeVisible()
  await page.getByRole('tab', { name: '설정', exact: true }).click()
  await page.getByRole('checkbox', { name: /서버의 DB · Redis 에 접속/ }).check()
  await expect(page.getByLabel('컨테이너 포트')).toHaveCount(0)
  await page.getByLabel('헬스체크 경로').fill('')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect.poll(() => app.docker_host_network).toBe(true)
  expect(app.health_path).toBe('')
  await page.getByRole('tab', { name: '데이터베이스' }).click()
  await expect(page.getByTestId('docker-db-warning')).toHaveCount(0)
})

test('버전 표시 (지금 · GitHub) 와 런타임 버전 설치·기본 변경·앱별 선택', async ({ page }) => {
  const backend = seededBackend()
  await backend.install(page)
  await acceptPopups(page)
  await page.goto('/')
  await expect(page.getByTestId('update-badge')).toHaveText('새 버전 v9.9.9')
  await expect(page.getByTestId('version-current')).toHaveText(`v${PKG_VERSION}`)
  await expect(page.getByTestId('version-latest')).toHaveText('v9.9.9')
  await expect(page.getByText('sudo rpanel-update')).toBeVisible()

  await menu(page).getByRole('link', { name: '런타임' }).click()
  await expect(page.getByRole('heading', { name: '런타임' })).toBeVisible()
  // Python: 3.13 고르기 → 설치하고 기본으로 변경 → 설치 끝나면 기본
  const py = page.getByRole('group', { name: 'Python 버전 고르기' })
  await py.getByLabel('Python 버전').selectOption('3.13')
  await py.getByRole('button', { name: '설치하고 기본으로 변경' }).click()
  await expect(page.getByText('3.13 설치를 시작했습니다. 끝나면 기본 버전이 됩니다')).toBeVisible()
  const pyRows = page.getByRole('table', { name: 'Python 설치된 버전' })
  const row313 = pyRows.getByRole('row', { name: /3\.13/ })
  await expect(row313.getByText('사용 가능')).toBeVisible({ timeout: 10000 })
  await expect(row313.getByText('기본', { exact: true })).toBeVisible()
  await expect(row313.getByText('3.13.9')).toBeVisible()
  // 다시 서버 기본으로
  await pyRows
    .getByRole('row', { name: /서버 기본/ })
    .getByRole('button', { name: '기본으로' })
    .click()
  await expect(pyRows.getByRole('row', { name: /서버 기본/ }).getByText('기본', { exact: true })).toBeVisible()

  // Rust: 직접 입력한 버전을 설치만 → 삭제
  const rs = page.getByRole('group', { name: 'Rust 버전 고르기' })
  await rs.getByLabel('Rust 버전', { exact: true }).selectOption('__custom')
  await rs.getByLabel('Rust 버전 직접 입력').fill('1.85')
  await rs.getByRole('button', { name: '설치만' }).click()
  const rsRows = page.getByRole('table', { name: 'Rust 설치된 버전' })
  await expect(rsRows.getByRole('row', { name: /1\.85/ }).getByText('사용 가능')).toBeVisible({ timeout: 10000 })
  await rsRows.getByRole('button', { name: 'Rust 1.85 삭제' }).click()
  await expect(rsRows.getByText('1.85')).toHaveCount(0)

  // 앱별 버전: Rust Git 앱 → 설정 탭에서 stable 대신 1.85 는 없음, 기본 따르기 / stable 고르기
  await page.goto('/apps/2')
  await page.getByRole('tab', { name: '설정' }).click()
  const pick = page.getByLabel('앱 런타임 버전')
  await expect(pick.locator('option').first()).toHaveText('기본 버전 따르기 (최신 안정판 (stable))')
  await pick.selectOption('stable')
  await page.getByRole('button', { name: '저장' }).first().click()
  await expect(page.getByText('버전을 저장했습니다. 다음 배포·적용부터 쓰입니다')).toBeVisible()
  expect(backend.db.apps.find((a) => a.id === 2).runtime_version).toBe('stable')
})

test('? 도움말 · 로그 메뉴 (종류별)', async ({ page }) => {
  const backend = seededBackend()
  backend.db.deployments.push({
    id: 77,
    app_id: 2,
    status: 'success',
    commit_sha: 'abc12345',
    triggered_by: 'manual',
    created_at: new Date().toISOString(),
    finished_at: new Date().toISOString(),
  })
  await backend.install(page)
  await page.goto('/projects')
  // 설명글은 ? 를 눌러야 보임
  const helpText = '서비스 단위로 앱(백엔드·프런트)을 묶어 관리합니다'
  await expect(page.getByText(helpText)).toHaveCount(0)
  await page.getByRole('button', { name: '프로젝트 도움말' }).click()
  await expect(page.getByRole('tooltip')).toContainText(helpText)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('tooltip')).toHaveCount(0)

  await menu(page).getByRole('link', { name: '로그' }).click()
  await expect(page.getByRole('heading', { name: '로그' })).toBeVisible()
  await expect(page.getByRole('tab', { name: '활동 기록' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: '배포 기록' }).click()
  await expect(page.getByRole('list', { name: '배포 기록' }).getByText('Example API')).toBeVisible()
  await page.getByRole('tab', { name: '서버 로그' }).click()
  await expect(page.getByText('starting rpanel 0.4.0')).toBeVisible()
  await page.getByRole('button', { name: 'SSH 접속' }).click()
  await expect(page.getByText('Failed password for root')).toBeVisible()
  await page.getByLabel('로그 검색').fill('accepted')
  await expect(page.getByText('Failed password for root')).toHaveCount(0)
  await expect(page.getByText('Accepted publickey for shop')).toBeVisible()
  await expect(page).toHaveURL(/tab=system/)
  await page.getByRole('tab', { name: '사이트 접속 로그' }).click()
  await expect(page.getByLabel('사이트 선택')).toHaveValue('2')
  await expect(page.getByTestId('stat-2xx')).toHaveText('3')
})

test('알림: 종 아이콘 · 목록 · 설정 · 시험 알림, 메뉴 순서, 도움말 위치', async ({ page }) => {
  const backend = seededBackend()
  backend.db.notifications.push(
    {
      id: 501,
      kind: 'deploy_failed',
      level: 'error',
      title: '배포 실패: {app} #{id}',
      params: { app: 'Example API', id: 9 },
      body: 'cargo build 실패',
      link: '/apps/2',
      read_at: null,
      created_at: new Date().toISOString(),
    },
    {
      id: 502,
      kind: 'disk_high',
      level: 'warning',
      title: '디스크 사용량 {pct}% ({mount})',
      params: { pct: 93, mount: '/' },
      body: null,
      link: '/',
      read_at: null,
      created_at: new Date().toISOString(),
    },
  )
  await backend.install(page)
  await acceptPopups(page)
  await page.goto('/')

  // 메뉴 순서: … 로그 · 런타임 · 보안 · 설정 · 관리자
  await expect(page.locator('[data-testid^=nav-group-]')).toHaveText([/웹사이트/, /데이터베이스/, /운영/, /시스템/])
  await expect(page.locator('aside nav a')).toHaveText(['대시보드', '사이트', '프로젝트', 'MariaDB', 'MongoDB', 'Redis', '백업', '로그', '알림', '런타임', '터미널', '보안', '설정', '관리자'])

  // 종 아이콘: 안 읽은 2개 → 펼치면 번역된 제목 → 누르면 링크로 이동하고 읽음
  await expect(page.getByTestId('notification-count').first()).toHaveText('2')
  await page.getByRole('button', { name: '알림 2개 안 읽음' }).first().click()
  const pop = page.getByRole('dialog', { name: '알림' })
  await expect(pop.getByText('디스크 사용량 93% (/)')).toBeVisible()
  await pop.getByText('배포 실패: Example API #9').click()
  await expect(page).toHaveURL(/\/apps\/2$/)
  await expect(page.getByTestId('notification-count').first()).toHaveText('1')

  // 설정: 잘못된 주소 거부 → 고친 뒤 저장 → 시험 알림
  await page.goto('/notifications?tab=settings')
  await page.getByLabel('배포·적용 성공').check()
  await page.getByLabel('Discord 웹훅 주소').fill('https://evil.example/hook')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('discord.com/api/webhooks')
  await page.getByLabel('Discord 웹훅 주소').fill('https://discord.com/api/webhooks/1/abc')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page.getByText('알림 설정을 저장했습니다')).toBeVisible()
  expect(backend.db.notifySettings.events.deploy_success).toBe(true)
  await page.getByRole('button', { name: '시험 알림 보내기' }).click()
  await expect(page.getByRole('list', { name: '시험 결과' })).toContainText('discord: 성공')

  // 목록: 모두 읽음 → 모두 지우기
  await page.getByRole('tab', { name: '알림 목록' }).click()
  const list = page.getByRole('list', { name: '알림 목록' })
  await expect(list.getByText('시험 알림입니다')).toBeVisible()
  await page.getByRole('button', { name: '모두 읽음' }).click()
  await expect(page.getByTestId('notification-count')).toHaveCount(0)
  await page.getByRole('button', { name: '모두 지우기' }).click()
  await expect(list.getByText('알림이 없습니다')).toBeVisible()

  // 빈 화면의 도움말은 위쪽 버튼 옆 ? 에
  await page.goto('/projects/1')
  backend.db.apps = []
  await page.reload()
  await expect(page.getByText('앱이 없습니다')).toBeVisible()
  await page.getByRole('button', { name: 'Example 도움말' }).click()
  await expect(page.getByRole('tooltip')).toContainText('Git 저장소에서 빌드하는 앱입니다')
})

test('https Git 주소 → SSH 주소로 바꾸기 안내', async ({ page }) => {
  const backend = seededBackend()
  backend.db.apps.find((a) => a.id === 2).git_url = 'https://github.com/me/myapp'
  await backend.install(page)
  await page.goto('/apps/2')
  await page.getByRole('tab', { name: 'Git · 웹훅' }).click()
  await expect(page.getByTestId('https-warning')).toContainText('https://github.com/me/myapp')
  await page.getByRole('button', { name: 'git@github.com:me/myapp.git 로 바꾸기' }).click()
  await expect(page.getByText('Git 주소를 git@github.com:me/myapp.git 로 바꿨습니다')).toBeVisible()
  await expect(page.getByTestId('https-warning')).toHaveCount(0)
  expect(backend.db.apps.find((a) => a.id === 2).git_url).toBe('git@github.com:me/myapp.git')
})

test('MariaDB 삭제: 이름을 입력해야 삭제되는 팝업 (브라우저 alert 없음)', async ({ page }) => {
  const backend = seededBackend()
  backend.db.dbs.push({ id: 30, app_id: null, name: 'shopdb', username: 'shopdb', env_key: 'DATABASE_URL', created_at: '' })
  await backend.install(page)
  let nativeDialogs = 0
  page.on('dialog', (d) => (nativeDialogs++, d.dismiss()))
  await page.goto('/mariadb')
  const card = page.getByTestId('db-shopdb')
  await card.getByRole('button', { name: '삭제', exact: true }).click()
  const dlg = page.getByRole('alertdialog', { name: '데이터베이스 삭제' })
  await expect(dlg).toContainText('shopdb')
  const ok = dlg.getByRole('button', { name: '삭제', exact: true })
  await expect(ok).toBeDisabled()
  // 취소하면 그대로
  await dlg.getByRole('button', { name: '취소' }).click()
  await expect(dlg).toHaveCount(0)
  await expect(card).toBeVisible()
  // 이름을 정확히 넣어야 삭제 버튼이 켜짐
  await card.getByRole('button', { name: '삭제', exact: true }).click()
  await dlg.getByLabel('확인을 위해 shopdb 를 입력하세요').fill('shop')
  await expect(ok).toBeDisabled()
  await dlg.getByLabel('확인을 위해 shopdb 를 입력하세요').fill('shopdb')
  await ok.click()
  await expect(page.getByText('shopdb 삭제됨')).toBeVisible()
  await expect(page.getByTestId('db-shopdb')).toHaveCount(0)
  expect(nativeDialogs).toBe(0)
})

test('서버가 업데이트됐는데 화면이 옛 버전이면 한 번 새로 고침, 그래도 다르면 안내', async ({ page }) => {
  const backend = createMockBackend()
  backend.db.loggedIn = true
  backend.db.version.current = '99.0.0'
  await backend.install(page)
  let loads = 0
  page.on('load', () => loads++)
  await page.goto('/')
  await expect(page.getByTestId('stale-bundle')).toContainText('v99.0.0')
  expect(loads).toBe(2) // 처음 + 자동 새로 고침 한 번
})

test('DB 웹 관리: 패널 관리자 화면에서 행 추가·수정·삭제, SQL 실행', async ({ page }) => {
  const backend = seededBackend()
  backend.db.dbs.push({ id: 31, app_id: 2, name: 'example_api', username: 'example_api', env_key: 'DATABASE_URL', created_at: '' })
  await backend.install(page)
  let nativeDialogs = 0
  page.on('dialog', (d) => (nativeDialogs++, d.dismiss()))
  await page.goto('/mariadb')
  await page.getByTestId('dbweb-example_api').click()
  await expect(page).toHaveURL(/\/mariadb\/31\/web$/)
  await page
    .getByTestId('db-tables')
    .getByRole('button', { name: /orders/ })
    .click()
  const rows = page.getByTestId('db-rows')
  await expect(rows).toContainText('사과')
  await expect(rows.getByText('NULL')).toBeVisible()

  // 추가
  await page.getByRole('button', { name: '+ 행 추가' }).click()
  const add = page.getByRole('dialog', { name: 'orders 행 추가' })
  await add.getByLabel(/^name/).fill('감')
  await add.getByRole('button', { name: '추가', exact: true }).click()
  await expect(rows).toContainText('감')
  expect(backend.db.dbweb.rows.at(-1)).toEqual([3, '감', null])

  // 수정 (바뀐 값만)
  await rows.getByRole('row').filter({ hasText: '사과' }).getByRole('button', { name: '수정' }).click()
  const edit = page.getByRole('dialog', { name: 'orders 행 수정' })
  await edit.getByLabel(/^name/).fill('청사과')
  await edit.getByRole('button', { name: '저장', exact: true }).click()
  await expect(rows).toContainText('청사과')

  // 삭제는 패널 팝업으로 확인
  await rows.getByRole('row').filter({ hasText: '배' }).getByRole('button', { name: '삭제' }).click()
  const dlg = page.getByRole('alertdialog', { name: '행 삭제' })
  await dlg.getByRole('button', { name: '삭제', exact: true }).click()
  await expect(rows.getByText('배', { exact: true })).toHaveCount(0)

  // SQL 실행: 결과 표, 오류 표시
  await page.getByRole('button', { name: /SQL 실행/ }).click()
  await page.getByTestId('sql-input').fill('SELECT * FROM orders')
  await page.getByRole('button', { name: '실행', exact: true }).click()
  await expect(page.getByTestId('sql-result')).toContainText('2행')
  await page.getByTestId('sql-input').fill('oops')
  await page.getByRole('button', { name: '실행', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('SQL syntax')
  expect(nativeDialogs).toBe(0)
})

test('DB 웹 관리: 패널 계정 없이 DB 계정으로 로그인 (/db)', async ({ page }) => {
  const backend = createMockBackend()
  await backend.install(page)
  await page.goto('/db')
  await expect(page.getByRole('heading', { name: 'DB 웹 관리' })).toBeVisible()
  await page.getByLabel('DB 계정').fill('example_api')
  await page.getByLabel('비밀번호').fill('wrong')
  await page.getByRole('button', { name: '로그인' }).click()
  await expect(page.getByRole('alert')).toContainText('올바르지 않습니다')
  await page.getByLabel('비밀번호').fill('secretpw')
  await page.getByRole('button', { name: '로그인' }).click()
  await expect(page.getByTestId('db-user')).toHaveText('example_api')
  await page
    .getByTestId('db-tables')
    .getByRole('button', { name: /orders/ })
    .click()
  await expect(page.getByTestId('db-rows')).toContainText('사과')
  // 새로 고침해도 세션 유지, 로그아웃하면 로그인 화면
  await page.reload()
  await expect(page.getByTestId('db-user')).toHaveText('example_api')
  await page.getByRole('button', { name: '로그아웃' }).click()
  await expect(page.getByLabel('DB 계정')).toBeVisible()
})

test('MongoDB 메뉴와 앱 데이터베이스 탭', async ({ page }) => {
  const backend = seededBackend()
  await backend.install(page)
  await acceptPopups(page)
  await page.goto('/apps/2')
  await page.getByRole('tab', { name: '데이터베이스' }).click()
  await page.getByTestId('app-mongo-create').click()
  await expect(page.getByText('MongoDB example_api 생성됨')).toBeVisible()
  expect(backend.db.mongos[0]).toMatchObject({ name: 'example_api', app_id: 2, env_key: 'MONGODB_URL' })
  await page.goto('/mongodb')
  await expect(page.getByText('MongoDB 8.0.4')).toBeVisible()
  await expect(page.getByText('example_api', { exact: true }).first()).toBeVisible()
  // 관리: 기본 계정 비밀번호 직접 바꾸기
  await page.getByTestId('mongo-example_api').getByRole('button', { name: '비밀번호 변경' }).first().click()
  const pwd = page.getByRole('dialog', { name: 'example_api 비밀번호 변경' })
  await pwd.getByRole('radio', { name: '직접 입력' }).check()
  await pwd.getByLabel('비밀번호').fill('Mongo_pass-2026')
  await pwd.getByTestId('pw-change-submit').click()
  await expect(page.getByTestId('mongo-password')).toHaveText('Mongo_pass-2026')
  expect(backend.db.mongos[0].password).toBe('Mongo_pass-2026')
})

test('프로젝트: 프런트·백엔드·관리자를 한 화면에서, /api/ 연결과 전체 배포', async ({ page }) => {
  const backend = seededBackend()
  backend.db.apps.push(
    { ...backend.db.apps[0], id: 3, name: 'Example Web', slug: 'example-web', kind: 'static', port: null, domains: 'example.com', api_proxy_port: null },
    { ...backend.db.apps[0], id: 4, name: 'Example Admin', slug: 'example-admin', kind: 'static', port: null, domains: 'admin.example.com', api_proxy_port: 8100 },
  )
  await backend.install(page)
  await acceptPopups(page)
  await page.goto('/projects/1')
  await expect(page.getByTestId('project-app-example-api')).toContainText('백엔드 (API)')
  await expect(page.getByTestId('project-app-example-admin')).toContainText('관리자 화면')
  // 사용자 화면 · 관리자 화면은 프런트엔드 한 묶음, 백엔드는 따로
  await expect(page.getByTestId('project-group-front').locator('[data-testid^=project-app-]')).toHaveCount(2)
  await expect(page.getByTestId('project-group-back').locator('[data-testid^=project-app-]')).toHaveCount(1)
  await expect(page.getByTestId('project-group-back')).toContainText('Example API')
  const web = page.getByTestId('project-app-example-web')
  await expect(web).toContainText('사용자 화면')
  await web.getByLabel('Example Web 의 /api/ 연결').selectOption('8100')
  await expect(page.getByText('저장했습니다 — 배포(적용)하면 반영됩니다')).toBeVisible()
  expect(backend.db.apps.find((a) => a.id === 3).api_proxy_port).toBe(8100)
  await page.getByTestId('deploy-all').click()
  await expect(page.getByText('3개 앱 배포를 시작했습니다')).toBeVisible()
})

test('패널 도메인 설정과 사이트 계정 표시', async ({ page }) => {
  const backend = seededBackend()
  await backend.install(page)
  await acceptPopups(page)
  await page.goto('/settings')
  await page.getByLabel('도메인', { exact: true }).fill('panel.example.com')
  await page.getByLabel('이메일 (인증서 만료 알림)').fill('a@b.co')
  await page.getByRole('button', { name: '연결', exact: true }).click()
  await expect(page.getByTestId('panel-domain')).toContainText('https://panel.example.com')
  await page.getByRole('button', { name: '해제' }).click()
  await expect(page.getByLabel('도메인', { exact: true })).toBeVisible()
  expect(backend.db.panelDomain).toBe(null)

  await page.goto('/sites')
  await expect(page.getByRole('link', { name: 'Git 배포' }).first()).toBeVisible()
})

test('2차 메뉴: 묶음 접기·펼치기와 화면 위 위치 표시', async ({ page }) => {
  const backend = seededBackend()
  await backend.install(page)
  await page.goto('/apps/2')
  // 앱 화면은 웹사이트 › 프로젝트
  const bar = page.getByTestId('section-bar')
  await expect(bar).toContainText('웹사이트')
  await expect(bar.getByRole('link', { name: '프로젝트' })).toHaveClass(/ring-1/)
  await bar.getByRole('link', { name: '사이트' }).click()
  await expect(page).toHaveURL(/\/sites$/)
  // 접은 묶음은 새로 고침해도 접힌 채로 (지금 화면이 속한 묶음은 항상 펼침)
  await page.getByTestId('nav-group-ops').click()
  await expect(page.locator('aside nav').getByRole('link', { name: '백업' })).toHaveCount(0)
  await page.reload()
  await expect(page.locator('aside nav').getByRole('link', { name: '백업' })).toHaveCount(0)
  await page.getByTestId('nav-group-ops').click()
  await page.locator('aside nav').getByRole('link', { name: '백업' }).click()
  await expect(page.getByTestId('section-bar')).toContainText('운영')
})

test('왼쪽 메뉴 접기 · 빠른 이동 · 사용자 메뉴', async ({ page }) => {
  const backend = seededBackend()
  await backend.install(page)
  await page.goto('/')
  // 접으면 아이콘만, 새로 고침해도 유지
  await page.locator('aside').getByRole('button', { name: '메뉴' }).click()
  await expect(page.locator('aside nav').getByText('프로젝트')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('aside nav').getByText('프로젝트')).toHaveCount(0)
  await page.locator('aside nav').getByRole('link', { name: '프로젝트' }).click()
  await expect(page).toHaveURL(/\/projects$/)
  await page.locator('aside').getByRole('button', { name: '메뉴' }).click()
  await expect(page.locator('aside nav').getByText('프로젝트')).toBeVisible()
  // Ctrl+K → 메뉴와 프로젝트 찾기
  await page.keyboard.press('Control+k')
  const search = page.getByRole('search').getByRole('combobox')
  await expect(search).toBeFocused()
  await search.fill('없는 이름')
  await expect(page.getByRole('search')).toContainText('찾을 수 없습니다')
  await search.fill('redis')
  await search.press('Enter')
  await expect(page).toHaveURL(/\/redis$/)
  await search.fill('exam')
  await page.getByRole('option', { name: /Example/ }).click()
  await expect(page).toHaveURL(/\/projects\/1$/)
  // 사용자 메뉴에서 로그아웃
  await page.getByTestId('user-menu').click()
  await page.getByRole('button', { name: '로그아웃' }).click()
  await expect(page.getByRole('heading', { name: '로그인' })).toBeVisible()
})

test('휴대폰 화면: 메뉴 열고 이동하면 닫힘', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const backend = seededBackend()
  await backend.install(page)
  await page.goto('/')
  await expect(page.locator('aside')).toBeHidden()
  await page.getByRole('button', { name: '메뉴' }).click()
  await menu(page).getByRole('link', { name: '사이트' }).click()
  await expect(page).toHaveURL(/\/sites$/)
  await expect(page.locator('aside')).toBeHidden()
})

test('알림 목록: 분류·수준으로 나눠 보기', async ({ page }) => {
  const backend = seededBackend()
  const n = (id, kind, level, title, params = {}) => ({ id, kind, level, title, params, body: null, link: null, read_at: null, created_at: new Date().toISOString() })
  backend.db.notifications.push(
    n(1, 'deploy_failed', 'error', '배포 실패: {app} #{id}', { app: 'Example API', id: 9 }),
    n(2, 'backup_success', 'success', '백업 완료: {target}', { target: 'example_api' }),
    n(3, 'disk_high', 'warning', '디스크 사용량 {pct}% ({mount})', { pct: 93, mount: '/' }),
  )
  await backend.install(page)
  await page.goto('/notifications')
  const list = page.getByRole('list', { name: '알림 목록' })
  await expect(list.locator('li p.text-sm')).toHaveCount(3)
  await expect(list.getByText('오늘')).toBeVisible()
  await page.getByRole('tab', { name: /^배포/ }).click()
  await expect(list.locator('li p.text-sm')).toHaveCount(1)
  await expect(list).toContainText('배포 실패: Example API #9')
  await page.getByRole('tab', { name: /^전체/ }).click()
  await page.getByLabel('알림 수준').selectOption('warning')
  await expect(list.locator('li p.text-sm')).toHaveCount(1)
  await expect(list).toContainText('디스크 사용량 93% (/)')
})

test('DB 버전: 올리기 · 내리기, 만든 DB 가 있으면 잠김', async ({ page }) => {
  const backend = seededBackend()
  await backend.install(page)
  await acceptPopups(page)
  // 예전 주소는 시스템 → 런타임의 데이터베이스 탭으로
  await page.goto('/db-versions')
  await expect(page).toHaveURL(/\/runtimes\?tab=db$/)
  await expect(page.getByRole('tab', { name: /데이터베이스/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('section-bar')).toContainText('시스템')
  await expect(page.getByTestId('engine-version-mariadb')).toHaveText('10.11.13-MariaDB')
  const maria = page.getByTestId('engine-mariadb')
  await expect(maria.getByText('사용 중')).toBeVisible()
  await maria.getByRole('button', { name: '↑ 이 버전으로 올리기' }).first().click()
  await expect(page.getByText('MariaDB 11.4 로 바꾸는 중입니다')).toBeVisible()
  await expect(page.getByTestId('engine-version-mariadb')).toHaveText('11.4.1')
  await expect(page.getByText('11.4 로 바꿨습니다')).toBeVisible()
  // 만든 DB 가 없으면 낮은 버전으로도 내릴 수 있음
  await expect(maria.getByRole('button', { name: '↓ 이 버전으로 내리기' })).toBeEnabled()
  // DB 를 만들면 바꿀 수 없음
  backend.db.dbs.push({ id: 40, app_id: null, name: 'shopdb', username: 'shopdb', env_key: 'DATABASE_URL', created_at: '' })
  await page.reload()
  await expect(page.getByTestId('engine-locked-mariadb')).toContainText('1개')
  await expect(page.getByTestId('engine-mariadb').getByRole('button', { name: '바꿀 수 없음' }).first()).toBeDisabled()
})

test('DB 웹 관리: MongoDB 문서 · Redis 키', async ({ page }) => {
  const backend = seededBackend()
  backend.db.mongos.push({ id: 50, app_id: 2, name: 'shop', username: 'shop', env_key: 'MONGODB_URL', created_at: '' })
  backend.db.apps[0].redis_db = 4
  await backend.install(page)
  await acceptPopups(page)
  await page.goto('/mongodb')
  await page.getByTestId('mongoweb-shop').click()
  await page
    .getByTestId('mongo-collections')
    .getByRole('button', { name: /orders/ })
    .click()
  const docs = page.getByTestId('mongo-docs')
  await expect(docs).toContainText('사과')
  await page.getByRole('button', { name: '+ 문서 추가' }).click()
  await page.getByLabel('문서 (JSON)').fill('{ "item": "배", "qty": 1 }')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(docs).toContainText('배')
  await page.getByLabel('찾기 조건 (JSON)').fill('{ "qty": 1 }')
  await page.getByRole('button', { name: '찾기' }).click()
  await expect(docs.locator('li')).toHaveCount(1)

  await page.goto('/redis')
  await page.getByTestId('redisweb').click()
  const keys = page.getByTestId('redis-keys')
  await expect(keys).toContainText('session:1')
  await page.getByLabel('키 패턴').fill('cache:*')
  await page.getByRole('button', { name: '찾기' }).click()
  await expect(keys.getByRole('button')).toHaveCount(1)
  await keys.getByRole('button', { name: /cache:home/ }).click()
  await page.getByLabel('값').fill('<p>new</p>')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page.getByText('저장했습니다')).toBeVisible()
  expect(backend.db.redisKeys['cache:home']).toBe('<p>new</p>')
})

test('새 앱: 백엔드 · 프런트 · 관리자 화면을 먼저 고름', async ({ page }) => {
  const backend = seededBackend()
  await backend.install(page)
  await page.goto('/projects/1')
  await page.getByRole('button', { name: '+ 새 앱' }).click()
  const dlg = page.getByRole('dialog', { name: '새 앱' })
  await expect(dlg.getByRole('radio', { name: /백엔드/ })).toHaveAttribute('aria-checked', 'true')
  await expect(dlg.getByRole('radio', { name: /관리자 화면/ })).toHaveCount(0)
  await dlg.getByRole('radio', { name: /프런트엔드/ }).click()
  await dlg.getByRole('radio', { name: /관리자 화면/ }).click()
  await expect(dlg.getByRole('radio', { name: /^Rust/ })).toHaveCount(0)
  await dlg.getByLabel('이름').fill('Example Admin')
  await dlg.getByLabel('Git 저장소').fill('https://github.com/a/admin.git')
  await dlg.getByLabel('API 연결 (백엔드)').selectOption('8100')
  await dlg.getByLabel('도메인').fill('admin.example.com')
  await dlg.getByRole('button', { name: '앱 만들기' }).click()
  await expect(page).toHaveURL(/\/apps\/\d+$/)
  expect(backend.db.apps.at(-1)).toMatchObject({ kind: 'static', app_role: 'admin', api_proxy_port: 8100, domains: 'admin.example.com' })
})

test('패널 접속 IP: 내 IP 없이는 저장 안 됨', async ({ page }) => {
  const backend = seededBackend()
  await backend.install(page)
  await page.goto('/settings')
  await expect(page.getByTestId('panel-access-state')).toHaveText('어디서나 접속 가능')
  // 설정 화면엔 '실제 IP' 칸에도 적용 버튼이 있어 패널 접속 칸 안에서만 찾음
  const access = page.locator('section', { has: page.getByTestId('panel-access-state') })
  await page.getByLabel('허용 IP · 대역 (한 줄에 하나)').fill('10.0.0.0/24')
  await access.getByRole('button', { name: '적용' }).click()
  await expect(page.getByRole('alert')).toContainText('203.0.113.9')
  await page.getByRole('button', { name: '+ 내 IP 추가' }).click()
  await access.getByRole('button', { name: '적용' }).click()
  await expect(page.getByTestId('panel-access-state')).toHaveText('제한 중 · 2개')
  expect(backend.db.panelAllow).toEqual(['10.0.0.0/24', '203.0.113.9'])
})

test('설정: 백업 · 프로젝트 저장 위치 바꾸기', async ({ page }) => {
  const backend = seededBackend()
  await backend.install(page)
  await acceptPopups(page)
  await page.goto('/settings')
  const bk = page.getByTestId('storage-backups')
  await expect(page.getByTestId('storage-path-backups')).toHaveText('/var/lib/rpanel/backups')
  await expect(bk).toContainText('기본 위치')
  await bk.getByLabel('백업 새 위치').fill('/etc/backups')
  await bk.getByRole('button', { name: '옮기기' }).click()
  await expect(page.getByText('시스템 폴더 안은 쓸 수 없습니다')).toBeVisible()
  await bk.getByLabel('백업 새 위치').fill('/data/rpanel-backups')
  await bk.getByRole('button', { name: '옮기기' }).click()
  await expect(page.getByTestId('storage-path-backups')).toHaveText('/data/rpanel-backups')
  await expect(bk).toContainText('바꾼 위치')
  await expect(page.getByTestId('storage-log')).toContainText('마지막 작업: 완료')
  await bk.getByRole('button', { name: '기본 위치로' }).click()
  await expect(page.getByTestId('storage-path-backups')).toHaveText('/var/lib/rpanel/backups')
  const pj = page.getByTestId('storage-projects')
  await pj.getByLabel('프로젝트 파일 새 위치').fill('/srv/rpanel')
  await pj.getByRole('button', { name: '옮기기' }).click()
  await expect(page.getByTestId('storage-path-projects')).toHaveText('/srv/rpanel')
})

test('배포 중지: 진행 중 표시 · 삭제 잠금 · 중지', async ({ page }) => {
  const backend = seededBackend()
  const at = new Date().toISOString()
  backend.db.deployments.push({ id: 30, app_id: 2, status: 'queued', hold: true, triggered_by: 1, commit_sha: null, error: null, started_at: null, finished_at: null, created_at: at })
  await backend.install(page)
  await acceptPopups(page)
  await page.goto('/apps/2')

  // 대기 중이어도 상단은 "배포 중…" + 중지 버튼, 헤더에는 진행 중 1개
  await expect(page.getByRole('button', { name: '배포 중…' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '■ 배포 중지' })).toBeVisible()
  await expect(page.getByTestId('active-deploy-count').first()).toHaveText('1')
  await page.getByRole('button', { name: '진행 중인 배포 1개' }).first().click()
  const pop = page.getByRole('dialog', { name: '진행 중인 배포' })
  await expect(pop.getByText('Example API')).toBeVisible()
  await page.keyboard.press('Escape')

  // 설정 탭: 삭제 버튼이 잠기고 안내 · 중지 버튼
  await page.getByRole('tab', { name: '설정' }).click()
  await expect(page.getByText('배포 #30 이(가) 진행 중이라 지금은 삭제할 수 없습니다')).toBeVisible()
  await expect(page.getByRole('button', { name: '앱 삭제' })).toBeDisabled()
  await page.getByRole('status').filter({ hasText: '배포 #30' }).getByRole('button', { name: '■ 중지' }).click()
  await expect(page.getByText('취소 요청을 보냈습니다')).toBeVisible()
  await expect(page.getByRole('button', { name: '앱 삭제' })).toBeEnabled()
  expect(backend.db.deployments.find((d) => d.id === 30).status).toBe('cancelled')
  // 상단도 다시 "배포" 로, 헤더 표시는 사라짐
  await expect(page.getByRole('button', { name: '배포', exact: true })).toBeVisible({ timeout: 10_000 })
  await expect(page.getByTestId('active-deploy-count')).toHaveCount(0, { timeout: 20_000 })

  // 로그 > 배포 기록: 진행 중 필터
  await page.goto('/logs?tab=deployments')
  await expect(page.getByRole('button', { name: '진행 중 0' })).toBeVisible()
  await page.getByRole('button', { name: '진행 중 0' }).click()
  await expect(page.getByText('진행 중인 배포가 없습니다')).toBeVisible()
})

test('2단계 인증: 켜기 → 로그인 두 번째 단계 · 복구 코드 → 끄기', async ({ page }) => {
  const backend = createMockBackend()
  await loginAs(page, backend)
  await page.goto('/security?tab=2fa')
  await expect(page.getByTestId('tfa-state')).toContainText('꺼짐')

  await page.getByRole('button', { name: '켜기', exact: true }).click()
  await expect(page.getByRole('img', { name: 'QR 코드' })).toBeVisible()
  await expect(page.getByTestId('totp-secret')).toHaveText('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP')
  await page.getByLabel('인증 코드').fill('000000')
  await page.getByRole('button', { name: '확인하고 켜기' }).click()
  await expect(page.getByRole('alert')).toContainText('코드가 맞지 않습니다')
  await page.getByLabel('인증 코드').fill('123456')
  await page.getByRole('button', { name: '확인하고 켜기' }).click()
  await expect(page.getByTestId('recovery-codes').locator('li')).toHaveCount(10)
  await page.getByRole('button', { name: '저장했습니다' }).click()
  await expect(page.getByTestId('tfa-state')).toContainText('켜짐')
  await expect(page.getByText('남은 복구 코드 10개')).toBeVisible()
  // 2단계 인증 필수: 켜면 끄기 버튼이 사라짐 (다시 끄고 진행)
  const policy = page.getByRole('switch', { name: '모든 관리자에게 2단계 인증 필수' })
  await page.addLocatorHandler(page.getByRole('alertdialog'), (d) => d.locator('button[type=submit]').click(), { noWaitAfter: true, times: 1 })
  await policy.click() // 제어 컴포넌트: 서버 응답 뒤에 바뀌므로 check() 대신 click
  await expect(page.getByTestId('policy-state')).toHaveText('켜짐')
  await expect(page.getByRole('button', { name: '끄기' })).toHaveCount(0)
  await policy.click()
  await expect(page.getByTestId('policy-state')).toHaveText('꺼짐')
  await page.goto('/admins')
  await expect(page.getByTestId('tfa-1')).toContainText('켜짐')

  // 다시 로그인: 비밀번호 다음에 코드
  backend.db.loggedIn = false
  await page.goto('/')
  await page.getByLabel('이메일').fill('admin@example.com')
  await page.getByLabel('비밀번호').fill('correct-horse-1')
  await page.getByRole('button', { name: '로그인' }).click()
  await expect(page.getByRole('heading', { name: '2단계 인증' })).toBeVisible()
  await page.getByLabel('인증 코드').fill('111111')
  await page.getByRole('button', { name: '확인' }).click()
  await expect(page.getByRole('alert')).toContainText('인증 코드가 맞지 않습니다')
  // 휴대폰이 없으면 복구 코드
  await page.getByLabel('인증 코드').fill('a1b2-c3d0')
  await page.getByRole('button', { name: '확인' }).click()
  await expect(page.getByRole('heading', { name: '대시보드' })).toBeVisible()
  expect(backend.db.totp.recovery).toHaveLength(9)

  // 끄기: 비밀번호 + 코드
  await page.goto('/security?tab=2fa')
  await expect(page.getByText('남은 복구 코드 9개')).toBeVisible()
  await page.getByRole('button', { name: '끄기' }).click()
  const dlg = page.getByRole('dialog', { name: '2단계 인증 끄기' })
  await dlg.getByLabel('비밀번호').fill('correct-horse-1')
  await dlg.getByLabel('인증 코드 또는 복구 코드').fill('123456')
  await dlg.getByRole('button', { name: '확인' }).click()
  await expect(page.getByTestId('tfa-state')).toContainText('꺼짐')
  expect(backend.db.totp.enabled).toBe(false)
})

test('보안: 점검 → 방화벽 규칙 · 차단 → 로그인 차단 해제 → 다른 관리자 2단계 초기화', async ({ page }) => {
  const backend = seededBackend()
  backend.db.admins.push({ id: 1001, email: 'ops@example.com', role: 'admin', created_at: '', last_login_at: null, totp_enabled: true })
  await backend.install(page)
  await acceptPopups(page)
  await page.goto('/')
  await menu(page).getByRole('link', { name: '보안' }).click()
  await expect(page.getByRole('heading', { name: '보안' })).toBeVisible()

  // 점검: 위험이 위로, 고칠 곳으로 바로 이동
  await expect(page.getByTestId('check-firewall')).toHaveAttribute('data-level', 'ok')
  await expect(page.getByTestId('check-certificates')).toContainText('만료됨: Example API')
  await expect(page.locator('[data-testid^=check-]').first()).toHaveAttribute('data-level', 'fail')
  await page.getByTestId('check-two_factor').getByRole('button', { name: '설정하기' }).click()
  await expect(page).toHaveURL(/tab=2fa/)

  // 방화벽
  await page.getByRole('tab', { name: '방화벽' }).click()
  await expect(page.getByTestId('firewall-state')).toContainText('켜짐')
  const rules = page.getByRole('table', { name: '규칙' })
  await expect(rules.getByRole('row', { name: /22\/tcp/ })).toContainText('보호됨')
  await rules.getByRole('row', { name: /3000\/tcp/ }).getByRole('button', { name: '지우기' }).click()
  await expect(rules.getByRole('row', { name: /3000\/tcp/ })).toHaveCount(0)
  await page.getByLabel('포트', { exact: true }).fill('70000')
  await page.getByRole('button', { name: '열기', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('1~65535')
  await page.getByLabel('포트', { exact: true }).fill('5000')
  await page.getByRole('button', { name: '열기', exact: true }).click()
  await expect(rules.getByRole('row', { name: /5000\/tcp/ })).toBeVisible()
  await page.getByLabel('IP 차단').fill('198.51.100.7')
  await page.getByRole('button', { name: '차단', exact: true }).click()
  await expect(rules.getByRole('row', { name: /198\.51\.100\.7/ })).toContainText('DENY IN')
  await page.getByRole('button', { name: '끄기' }).click()
  await expect(page.getByTestId('firewall-state')).toContainText('꺼짐')
  await expect(page.getByText('ufw allow 5000/tcp')).toBeVisible()

  // 로그인 보안: 내 로그인 세션 → 다른 기기 로그아웃
  await page.getByRole('tab', { name: '로그인 보안' }).click()
  const sessions = page.getByTestId('session-row')
  await expect(sessions).toHaveCount(2)
  await expect(sessions.first()).toContainText('Chrome · Windows')
  await expect(sessions.first()).toContainText('이 기기')
  await expect(sessions.nth(1)).toContainText('Safari · iOS')
  await page.getByRole('button', { name: '다른 기기 모두 로그아웃' }).click()
  await expect(page.getByText('다른 기기 1개를 로그아웃시켰습니다')).toBeVisible()
  await expect(sessions).toHaveCount(1)
  // 막힌 IP 해제, 실패 기록
  await expect(page.getByTestId('panel-access-state')).toHaveText('어디서나 접속 가능')
  const limits = page.getByRole('table', { name: '로그인 시도 제한' })
  await expect(limits).toContainText('차단됨')
  await limits.getByRole('button', { name: '해제' }).click()
  await expect(page.getByText('지금 막힌 IP·계정이 없습니다')).toBeVisible()
  await expect(page.getByRole('table', { name: '최근 로그인 실패' })).toContainText('비밀번호 틀림')

  // 관리자: 다른 관리자의 2단계 인증 초기화
  await page.goto('/admins')
  await expect(page.getByTestId('tfa-1001')).toContainText('켜짐')
  await page.getByRole('button', { name: '2단계 인증 초기화' }).click()
  await expect(page.getByTestId('tfa-1001')).toContainText('꺼짐')
})

test('2단계 인증 필수: 등록 전에는 등록 화면만 → 등록하면 패널', async ({ page }) => {
  const backend = createMockBackend()
  backend.db.require2fa = true
  await loginAs(page, backend)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '2단계 인증 등록이 필요합니다' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: /주 메뉴/ })).toHaveCount(0)
  await page.getByRole('button', { name: '켜기', exact: true }).click()
  await page.getByLabel('인증 코드').fill('123456')
  await page.getByRole('button', { name: '확인하고 켜기' }).click()
  await expect(page.getByTestId('recovery-codes').locator('li')).toHaveCount(10)
  await page.getByRole('button', { name: '저장했습니다' }).click()
  await expect(page.getByRole('heading', { name: '대시보드' })).toBeVisible()
})

test('보기 전용 계정: 안내 · 비밀 탭 숨김 · 바꾸기 막힘', async ({ page }) => {
  const backend = seededBackend()
  backend.db.user.role = 'viewer'
  await backend.install(page)
  await page.goto('/apps/2')
  await expect(page.getByTestId('viewer-banner')).toBeVisible()
  await expect(page.getByRole('tab', { name: '환경변수' })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Git · 웹훅' })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: '데이터베이스' })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: '백업' })).toBeVisible()
  await page.getByRole('button', { name: '배포', exact: true }).click()
  await expect(page.getByText('보기 전용 계정은 바꿀 수 없습니다')).toBeVisible()
  expect(backend.db.deployments).toHaveLength(0)
})

test('관리자: 보기 전용 계정 추가 → 역할 표시 · 관리자로 바꾸기', async ({ page }) => {
  const backend = seededBackend()
  await backend.install(page)
  await page.goto('/admins')
  await page.getByRole('button', { name: '+ 관리자 추가' }).click()
  const dlg = page.getByRole('dialog', { name: '관리자 추가' })
  await dlg.getByLabel('이메일 (로그인 아이디)').fill('viewer@example.com')
  await dlg.getByLabel('비밀번호').fill('viewer-pass-123')
  await dlg.getByLabel('역할').selectOption('viewer')
  await dlg.getByRole('button', { name: '추가' }).click()
  const id = backend.db.admins.find((u) => u.email === 'viewer@example.com').id
  await expect(page.getByTestId(`role-${id}`)).toHaveText('보기 전용')
  await page.getByRole('row', { name: /viewer@example\.com/ }).getByRole('button', { name: '수정' }).click()
  const edit = page.getByRole('dialog', { name: '관리자 수정' })
  await edit.getByLabel('역할').selectOption('admin')
  await edit.getByRole('button', { name: '저장' }).click()
  await expect(page.getByTestId(`role-${id}`)).toHaveCount(0)
  // 내 계정은 역할을 바꿀 수 없음 (칸이 없음)
  await page.getByRole('row', { name: /admin@example\.com/ }).getByRole('button', { name: '수정' }).click()
  await expect(page.getByRole('dialog', { name: '관리자 수정' }).getByLabel('역할')).toHaveCount(0)
})

test('터미널: 사이트 터미널 입출력 · 서버 터미널은 꺼짐 안내 → 2단계 인증 코드로 열기', async ({ page }) => {
  const backend = seededBackend()
  backend.db.apps.push({ ...backend.db.apps[0], id: 7, project_id: null, name: 'Blog', slug: 'blog-example-com', kind: 'static', source: 'files', git_url: null, domains: 'blog.example.com', site_user: 'blog' })
  await backend.install(page)
  await page.goto('/')
  await menu(page).getByRole('link', { name: '터미널' }).click()
  await expect(page.getByRole('heading', { name: '터미널', exact: true })).toBeVisible()

  // 서버 터미널: 꺼져 있으면 켜는 명령만 안내 (패널에서 켜는 버튼 없음)
  await expect(page.getByTestId('root-terminal-state')).toHaveText('꺼짐')
  await expect(page.getByText('sudo rpanel-terminal on', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'root 로 열기' })).toHaveCount(0)

  // 사이트 터미널 열기 → 입력이 서버로 가고 출력이 화면에
  await page.getByRole('combobox', { name: '사이트', exact: true }).selectOption({ label: 'blog.example.com (blog)' })
  await page.getByRole('button', { name: '열기', exact: true }).click()
  const term = page.getByTestId('terminal')
  await expect(term).toHaveAttribute('data-state', 'open')
  await expect(term).toContainText('site@server:~$')
  await term.click()
  await page.keyboard.type('ls -la')
  await page.keyboard.press('Enter')
  await expect(term).toContainText('you typed: ls -la')
  expect(backend.db.terminal.opened[0]).toEqual({ kind: 'site', app_id: 7 })
  expect(backend.db.terminal.size?.[0]).toBeGreaterThan(20)
  // exit → 닫힘 표시, 다시 연결 가능
  await page.keyboard.type('exit')
  await page.keyboard.press('Enter')
  await expect(term).toContainText('터미널이 닫혔습니다')
  await expect(page.getByRole('button', { name: '다시 연결' })).toBeVisible()
  await page.getByRole('button', { name: 'blog 닫기' }).click()
  await expect(page.getByTestId('terminal')).toHaveCount(0)

  // 서버 터미널 켜짐 + 2단계 인증 → 코드 넣고 열기
  backend.db.terminal.root = true
  backend.db.terminal.twofa = true
  await page.reload()
  await expect(page.getByTestId('root-terminal-state')).toHaveText('켜짐')
  await page.getByLabel('인증 코드').fill('111111')
  await page.getByRole('button', { name: 'root 로 열기' }).click()
  await expect(page.getByTestId('terminal')).toContainText('인증 코드가 맞지 않습니다')
  await page.getByRole('button', { name: 'root 닫기' }).click()
  await page.getByLabel('인증 코드').fill('246810')
  await page.getByRole('button', { name: 'root 로 열기' }).click()
  await expect(page.getByTestId('terminal')).toContainText('root@server:~#')
  await expect(page.getByText('root 권한입니다.', { exact: false })).toBeVisible()

  // 사이트 화면의 터미널 탭
  await page.goto('/apps/7?tab=terminal')
  await page.getByRole('button', { name: '터미널 열기' }).click()
  await expect(page.getByTestId('terminal')).toContainText('site@server:~$')
})

test('서버 보호: fail2ban 켜기(자동 설치) · 자동 업데이트 · 바이러스 검사 → 격리 · 접속자 실제 IP', async ({ page }) => {
  const backend = createMockBackend()
  await loginAs(page, backend)

  // fail2ban: 스위치 하나로 설치 + 켜기, 차단 해제
  await page.goto('/security?tab=fail2ban')
  await expect(page.getByTestId('f2b-state')).toContainText('설치되어 있지 않음')
  await page.getByRole('switch', { name: 'fail2ban 사용' }).click()
  await expect(page.getByTestId('f2b-state')).toContainText('동작 중')
  expect(backend.db.f2b.settings.maxretry).toBe(5)
  await expect(page.getByTestId('jail-sshd')).toBeVisible()
  await page.getByRole('list', { name: '차단된 IP' }).getByRole('button', { name: '해제' }).click()
  await expect(page.getByText('지금 차단된 IP 가 없습니다')).toBeVisible()
  await page.getByLabel('IP 직접 차단 (SSH)').fill('203.0.113.9')
  await page.getByRole('button', { name: '차단', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('막을 수 없습니다')

  // 자동 보안 업데이트
  await page.goto('/security?tab=updates')
  await expect(page.getByTestId('au-state')).toContainText('꺼짐')
  await expect(page.getByTestId('au-pending')).toContainText('3개 (보안 1개)')
  await page.getByRole('switch', { name: '필요하면 서버 자동 재시작' }).check()
  await page.getByLabel('재시작 시각').fill('03:15')
  await page.getByRole('button', { name: '저장하고 켜기' }).click()
  await expect(page.getByTestId('au-state')).toContainText('켜짐')
  expect(backend.db.au).toMatchObject({ enabled: true, reboot: true, reboot_time: '03:15', scope: 'security' })

  // 바이러스 검사: 설치 → 검사 → 격리 → 되돌리기
  await page.goto('/security?tab=antivirus')
  await page.getByTestId('av-install').click()
  await expect(page.getByTestId('av-db')).toContainText('최신화')
  await page.getByTestId('av-scan').click()
  await expect(page.getByTestId('av-last')).toContainText('감염 파일 발견')
  await expect(page.getByTestId('av-found')).toContainText('/home/example/htdocs/up.php')
  await page.addLocatorHandler(page.getByRole('alertdialog'), (d) => d.locator('button[type=submit]').click(), { noWaitAfter: true, times: 2 })
  await page.getByRole('button', { name: '격리', exact: true }).click()
  await expect(page.getByTestId('av-found')).toContainText('처리됨')
  await expect(page.getByRole('list', { name: '격리함' })).toContainText('Php.Webshell.Generic')
  await page.getByRole('button', { name: '되돌리기' }).click()
  await expect(page.getByRole('list', { name: '격리함' })).toHaveCount(0)

  // 접속자 IP: 10.0.0.10(프록시) → 실제 공인 IP
  await page.goto('/security?tab=logins')
  await expect(page.getByTestId('realip-seen')).toHaveText('10.0.0.10')
  await expect(page.getByText('203.0.113.9 입니다')).toBeVisible()
  await page.getByTestId('realip-fix').click()
  await expect(page.getByTestId('realip-seen')).toHaveText('203.0.113.9')
  await expect(page.getByTestId('realip-state')).toContainText('10.0.0.10')
})

test('서버 재시작: 비밀번호 확인 → 카운트다운 → 취소', async ({ page }) => {
  const backend = createMockBackend()
  await loginAs(page, backend)
  await page.goto('/')
  await page.getByTestId('reboot-open').click()
  const dlg = page.getByRole('dialog', { name: '서버 재시작' })
  await dlg.getByLabel('내 비밀번호').fill('wrong-password')
  await dlg.getByRole('button', { name: '재시작', exact: true }).click()
  await expect(dlg.getByRole('alert')).toContainText('비밀번호가 올바르지 않습니다')
  expect(backend.db.reboot).toBe(false)
  await dlg.getByLabel('내 비밀번호').fill('correct-horse-1')
  await dlg.getByRole('button', { name: '재시작', exact: true }).click()
  await expect(page.getByTestId('reboot-countdown')).toContainText('초 뒤에 재시작합니다')
  expect(backend.db.reboot).toBe(true)
  await page.getByRole('button', { name: '재시작 취소' }).click()
  await expect(dlg).toHaveCount(0)
  expect(backend.db.reboot).toBe(false)
})

test('패널 업데이트: 새 버전 → 비밀번호 확인 → 진행 기록 → 완료', async ({ page }) => {
  const backend = createMockBackend()
  await loginAs(page, backend)
  await page.goto('/')
  await page.getByTestId('update-open').click()
  const dlg = page.getByRole('dialog', { name: '패널 업데이트' })
  // 한 글자씩 쳐도 포커스가 비밀번호 칸에 남아야 함 (전에는 첫 글자 뒤 ✕ 버튼으로 튐)
  const pw = dlg.getByLabel('내 비밀번호')
  await expect(pw).toBeFocused()
  await page.keyboard.type('wrong-password')
  await expect(pw).toHaveValue('wrong-password')
  await expect(pw).toBeFocused()
  await dlg.getByTestId('update-start').click()
  await expect(dlg.getByRole('alert')).toContainText('비밀번호가 올바르지 않습니다')
  expect(backend.db.update.running).toBe(false)
  await dlg.getByLabel('내 비밀번호').fill('correct-horse-1')
  await dlg.getByTestId('update-start').click()
  await expect(dlg.getByTestId('update-log')).toContainText('새 버전 확인')
  await expect(dlg.getByTestId('update-result')).toContainText('v9.9.9 로 업데이트했습니다', { timeout: 15000 })
  await expect(dlg.getByTestId('update-log')).toContainText('업데이트 완료')
  await expect(dlg.getByTestId('update-reload')).toBeVisible()
})

test('SSH: 키 등록 → 포트 · 키로만 로그인 (키 없으면 막힘)', async ({ page }) => {
  const backend = createMockBackend()
  await loginAs(page, backend)
  await page.goto('/security?tab=ssh')
  await expect(page.getByTestId('ssh-state')).toContainText('22')
  // 키 없이 "키로만" → 경고 · 적용 막힘
  await page.getByRole('radio', { name: /SSH 키로만/ }).check()
  await expect(page.getByTestId('ssh-lockout')).toBeVisible()
  await expect(page.getByTestId('ssh-save')).toBeDisabled()
  // admin1 에 키 등록 (개인 키는 거부)
  await page.getByRole('tab', { name: /admin1/ }).click()
  await page.getByLabel('공개 키 붙여 넣기 (admin1)').fill('-----BEGIN OPENSSH PRIVATE KEY-----')
  await page.getByTestId('ssh-key-add').click()
  let dlg = page.getByRole('dialog', { name: 'SSH 키 등록' })
  await dlg.getByLabel('내 비밀번호').fill('correct-horse-1')
  await dlg.getByRole('button', { name: '키 등록' }).click()
  await expect(dlg.getByRole('alert')).toContainText('개인 키')
  await dlg.getByRole('button', { name: '취소' }).click()
  await page.getByLabel('공개 키 붙여 넣기 (admin1)').fill('ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGq0b2Zm me@laptop')
  await page.getByTestId('ssh-key-add').click()
  dlg = page.getByRole('dialog', { name: 'SSH 키 등록' })
  await dlg.getByLabel('내 비밀번호').fill('correct-horse-1')
  await dlg.getByRole('button', { name: '키 등록' }).click()
  await expect(page.getByTestId('ssh-key')).toContainText('me@laptop')
  // 포트 2222 + 키로만 적용
  await page.getByLabel('SSH 포트').fill('2222')
  await expect(page.getByTestId('ssh-port-warn')).toContainText('보안 그룹')
  await expect(page.getByTestId('ssh-lockout')).toHaveCount(0)
  await page.getByTestId('ssh-save').click()
  dlg = page.getByRole('dialog', { name: 'SSH 설정 적용' })
  await expect(dlg).toContainText('포트 22 → 2222')
  await dlg.getByLabel('내 비밀번호').fill('correct-horse-1')
  await dlg.getByRole('button', { name: '적용' }).click()
  await expect(page.getByTestId('ssh-state')).toContainText('2222')
  await expect(page.getByTestId('ssh-state')).toContainText('꺼짐 · 키로만')
  expect(backend.db.ssh).toMatchObject({ port: 2222, password_login: false, sites_password: true })
})

test('설정: 앞단 프록시 HTTPS 켜기 → 사이트별 인증서 확인', async ({ page }) => {
  const backend = createMockBackend()
  await loginAs(page, backend)
  await page.goto('/settings#edge-https')
  const sw = page.getByTestId('edge-https-switch')
  await expect(sw).not.toBeChecked()
  await sw.click() // 서버 응답 뒤에 켜짐으로 바뀜
  await expect(sw).toBeChecked()
  const rows = page.getByTestId('edge-site')
  await expect(rows.filter({ hasText: 'shop.example.com' })).toContainText('61일 남음')
  await expect(rows.filter({ hasText: 'blog.example.com' })).toContainText('hostname mismatch')
  await expect(page.getByText('10.0.0.10:443')).toBeVisible()
  await page.getByLabel('확인할 곳').selectOption('dns')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page.getByText('사이트 도메인 주소로 접속해 확인합니다.')).toBeVisible()
  expect(backend.db.edgeHttps).toMatchObject({ enabled: true, via: 'dns' })
})

test('바이러스 검사: 진행 상황 (서명 불러오기 → 파일 수)', async ({ page }) => {
  const backend = createMockBackend()
  backend.db.av.installed = true
  backend.db.av.running = true
  backend.db.av.last = { status: 'running', target: 'all', started: Math.floor(Date.now() / 1000) - 75, by: 'panel' }
  backend.db.av.progress = { done: 0, total: 5000 }
  await loginAs(page, backend)
  await page.goto('/security?tab=antivirus')
  await expect(page.getByTestId('av-progress')).toContainText('바이러스 서명을 불러오는 중')
  await expect(page.getByTestId('av-progress')).toContainText('1분')
  backend.db.av.progress = { done: 1200, total: 5000 }
  await expect(page.getByTestId('av-progress')).toContainText('1,200 / 5,000', { timeout: 10000 })
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '24')
})
