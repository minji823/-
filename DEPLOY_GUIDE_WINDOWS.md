# 데모 사이트 배포 안내 (Windows)

이 문서를 끝까지 따라 하면 포트폴리오용 데모 사이트가 인터넷에 올라갑니다. 처음이라면 1~2시간 정도 잡으세요. 모든 단계는 무료 요금제로 할 수 있습니다.

## 목차

- [시작 전에](#시작-전에)
- [1단계: 필요한 프로그램 설치](#1단계-필요한-프로그램-설치)
- [2단계: 소스 코드 내려받기](#2단계-소스-코드-내려받기)
- [3단계: Supabase 프로젝트 만들기](#3단계-supabase-프로젝트-만들기)
- [4단계: 설정 파일(.env.local) 채우기](#4단계-설정-파일envlocal-채우기)
- [5단계: 데이터베이스 준비 명령 실행](#5단계-데이터베이스-준비-명령-실행)
- [6단계(선택): 내 컴퓨터에서 미리 띄워 보기](#6단계선택-내-컴퓨터에서-미리-띄워-보기)
- [7단계: Vercel에 배포하기](#7단계-vercel에-배포하기)
- [8단계: 배포된 사이트 확인하고 주소 전달하기](#8단계-배포된-사이트-확인하고-주소-전달하기)
- [9단계: 매일 데이터 초기화 켜기 (GitHub)](#9단계-매일-데이터-초기화-켜기-github)
- [문제가 생겼을 때](#문제가-생겼을-때)
- [하지 말아야 할 것](#하지-말아야-할-것)

---

## 시작 전에

### 이 문서로 하는 일

| 할 일                 | 쓰는 곳             | 하는 단계 |
| --------------------- | ------------------- | --------- |
| 필요한 프로그램 설치  | 내 PC               | 1단계     |
| 소스 코드 내려받기    | 내 PC (터미널)      | 2단계     |
| 데이터베이스 만들기   | Supabase (웹사이트) | 3~5단계   |
| 사이트 배포           | Vercel (웹사이트)   | 7~8단계   |
| 매일 자동 초기화 켜기 | GitHub (웹사이트)   | 9단계     |

### 준비물

- Windows PC 1대와 관리자 권한(프로그램 설치용)
- GitHub 계정 `minji823`의 아이디·비밀번호 (소스 코드는 이미 https://github.com/minji823/- 에 올라가 있습니다)
- 이메일 주소 1개 (Supabase, Vercel 가입용)
- 메모장: 중간에 나오는 비밀번호·주소·키를 잠깐 적어 둘 곳

### 터미널 쓰는 법

이 문서에서 "터미널"은 Windows의 **PowerShell**입니다.

1. 키보드에서 `Windows 키`를 누르고 `powershell`을 입력한 뒤 **Windows PowerShell**을 클릭합니다.
2. 문서의 회색 상자 안 명령어를 복사해서 터미널에 붙여 넣습니다. 터미널에서는 `마우스 오른쪽 클릭` 또는 `Ctrl+V`가 붙여넣기입니다.
3. `Enter`를 누르고, 다음 줄의 `PS C:\...>`가 다시 나타날 때까지 기다립니다. 그 전에 다음 명령을 넣지 마세요.
4. 명령어는 **한 줄씩** 넣습니다. 상자에 여러 줄이 있으면 한 줄 넣고 끝나면 다음 줄을 넣습니다.

빨간 글씨가 나오면 화면 전체를 캡처해서 개발 담당자에게 보내 주세요. 노란 글씨(`WARN`)는 대부분 무시해도 됩니다.

### 꼭 지킬 것

- **실제 운영 중인 서비스의 Supabase·Vercel은 절대 건드리지 않습니다.** 이 데모는 새로 만든 계정·프로젝트에만 올립니다.
- 4단계에서 만드는 `.env.local` 파일에는 비밀번호와 키가 들어갑니다. 카톡·메일·스크린샷으로 남에게 보내지 말고, GitHub에도 올리지 않습니다.
- 문서에 없는 명령어는 실행하지 않습니다. 막히면 거기서 멈추고 물어봐 주세요.

---

## 1단계: 필요한 프로그램 설치

프로그램 3개를 설치합니다: Git(소스 코드 내려받기), Node.js(사이트 실행), pnpm(부품 설치). 한 번만 하면 됩니다.

1. **Git 설치**: https://git-scm.com/download/win 에서 "64-bit Git for Windows Setup"을 받아 실행합니다. 설치 화면의 질문은 바꾸지 말고 계속 `Next`, 마지막에 `Install`을 누릅니다.
2. **Node.js 설치**: https://nodejs.org 에서 **LTS**라고 적힌 Windows 설치 파일(.msi)을 받아 실행합니다. 역시 기본값 그대로 `Next`를 누릅니다. "Tools for Native Modules" 체크 상자는 **체크하지 않습니다**.
3. **터미널을 모두 닫고 새로 엽니다.** 설치한 프로그램은 새로 연 터미널에서만 보입니다.
4. 아래 명령을 넣습니다. 터미널이 스크립트를 실행할 수 있게 허용하는 설정입니다. `[Y] 예` 같은 질문이 나오면 `Y`를 입력하고 `Enter`를 누릅니다.

   ```
   Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
   ```

5. pnpm을 설치합니다.

   ```
   npm install -g pnpm@10.12.1
   ```

6. **터미널을 한 번 더 닫고 새로 엽니다.** 그다음 아래 명령을 한 줄씩 넣어 설치를 확인합니다.

   ```
   git --version
   node --version
   pnpm --version
   ```

   각각 `git version 2.…`, `v22.…`(또는 v24 등 22 이상), `10.12.1`처럼 숫자가 나오면 성공입니다. "인식되지 않습니다"라는 빨간 글씨가 나오면 해당 프로그램을 다시 설치하고 터미널을 새로 엽니다.

---

## 2단계: 소스 코드 내려받기

작업 폴더는 `C:\dev\demo-campaign-hub`로 만듭니다. 폴더 경로에 한글이나 띄어쓰기가 들어가면 오류가 날 수 있어서 이 위치를 씁니다.

아래 명령을 한 줄씩 넣습니다.

```
mkdir C:\dev
cd C:\dev
git clone https://github.com/minji823/-.git demo-campaign-hub
cd demo-campaign-hub
```

- `git clone` 줄 끝의 `demo-campaign-hub`를 빼먹지 마세요. 저장소 이름이 `-`라서, 이 부분이 없으면 이름이 `-`인 폴더가 생겨 다루기 어렵습니다.
- `mkdir C:\dev`에서 "이미 있습니다"라는 메시지가 나오면 무시하고 다음 줄로 넘어갑니다.
- GitHub 로그인 창이 뜨면 `minji823` 계정으로 로그인합니다.

이제 터미널 줄 앞이 `PS C:\dev\demo-campaign-hub>`로 보여야 합니다. 이후 모든 명령은 이 위치에서 실행합니다. 터미널을 새로 열었다면 항상 `cd C:\dev\demo-campaign-hub`부터 넣으세요.

이어서 사이트에 필요한 부품을 설치합니다. 몇 분 걸립니다.

```
pnpm install
```

마지막에 `Done in …`이 나오면 성공입니다.

---

## 3단계: Supabase 프로젝트 만들기

Supabase는 데모 사이트의 데이터베이스·로그인·파일 저장을 맡는 서비스입니다. 무료 요금제(Free)로 충분합니다.

1. https://supabase.com 에서 `Start your project`를 누르고 **Continue with GitHub**로 `minji823` 계정으로 가입합니다.
2. 조직(Organization)을 만들라고 하면 이름은 아무거나(예: `portfolio`), 플랜은 **Free**를 고릅니다.
3. **New project**를 누르고 아래처럼 입력합니다.

   | 항목              | 입력값                              |
   | ----------------- | ----------------------------------- |
   | Project name      | `demo-campaign-hub`                 |
   | Database Password | 직접 정한 비밀번호 (아래 규칙 참고) |
   | Region            | **Northeast Asia (Seoul)**          |

   **비밀번호 규칙: 영문과 숫자만, 16자 이상**으로 만듭니다(예: `Demo2026abcd1234xyz`). `!`, `@`, `#` 같은 특수문자가 들어가면 4단계에서 주소가 깨져 접속이 안 됩니다. `Generate a password` 버튼은 특수문자를 넣을 수 있으니 쓰지 마세요. 이 비밀번호는 메모장에 적어 둡니다.

4. `Create new project`를 누르고 1~2분 기다립니다. 화면의 준비 중 표시가 사라지면 끝입니다.

무료 프로젝트는 일주일 동안 아무도 쓰지 않으면 일시 정지됩니다. 9단계의 매일 초기화를 켜 두면 매일 사용 기록이 남아 정지되지 않습니다.

---

## 4단계: 설정 파일(.env.local) 채우기

사이트가 내 Supabase에 접속하려면 주소와 키를 `.env.local` 파일에 적어야 합니다. 예시 파일을 복사해서 빈칸만 채웁니다.

1. 터미널에서 예시 파일을 복사하고 메모장으로 엽니다(한 줄씩).

   ```
   Copy-Item .env.example .env.local
   notepad .env.local
   ```

2. 메모장에서 아래 표의 5개 항목을 찾아 **큰따옴표("") 안쪽만** 바꿉니다. `#`으로 시작하는 줄은 설명이니 건드리지 않습니다.

   | 항목                       | 어디서 가져오나                                                                                                       |
   | -------------------------- | --------------------------------------------------------------------------------------------------------------------- |
   | `DATABASE_URL`             | Supabase 프로젝트 화면 맨 위 **Connect** 버튼 → **ORMs** 탭 → Prisma 선택 → 보이는 `DATABASE_URL` 값                  |
   | `DIRECT_URL`               | 같은 화면의 `DIRECT_URL` 값                                                                                           |
   | `SUPABASE_URL`             | `https://프로젝트ID.supabase.co` (프로젝트ID는 브라우저 주소창 `supabase.com/dashboard/project/` 뒤의 영문·숫자 20자) |
   | `SUPABASE_PUBLISHABLE_KEY` | 왼쪽 아래 톱니바퀴 **Project Settings** → **API Keys** → Publishable key (`sb_publishable_`로 시작)                   |
   | `SUPABASE_SECRET_KEY`      | 같은 화면의 Secret keys → 복사 버튼 (`sb_secret_`로 시작)                                                             |

3. `DATABASE_URL`과 `DIRECT_URL`에 들어 있는 `[YOUR-PASSWORD]`를 3단계에서 정한 비밀번호로 바꿉니다. 대괄호 `[ ]`까지 지우고 비밀번호만 남깁니다.
4. `DATABASE_URL` 끝에 `&connection_limit=5`가 없으면 붙입니다. 결과는 아래 모양이어야 합니다(영문·숫자 부분은 사람마다 다름).

   ```
   DATABASE_URL="postgresql://postgres.abcd1234:Demo2026abcd1234xyz@aws-0-ap-northeast-2.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=5"
   DIRECT_URL="postgresql://postgres.abcd1234:Demo2026abcd1234xyz@aws-0-ap-northeast-2.pooler.supabase.com:5432/postgres"
   ```

5. `CRON_SECRET`은 직접 만든 긴 무작위 문자열입니다. 터미널에 아래 명령을 넣으면 64자짜리 문자열이 나옵니다. 그 값을 복사해 `CRON_SECRET=""` 따옴표 안에 붙입니다.

   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

6. 메모장에서 `Ctrl+S`로 저장하고 닫습니다. 나머지 항목(`GOOGLE_MAPS_EMBED_KEY`, `GA_MEASUREMENT_ID`, `ADMIN_` 등)은 비워 둔 채로 둡니다. `SOCIAL_OAUTH_ENABLED="false"`도 그대로 둡니다.

이 파일은 7·9단계에서 다시 씁니다. 지우지 마세요.

---

## 5단계: 데이터베이스 준비 명령 실행

명령 4개로 빈 Supabase에 표를 만들고, 데모 계정과 예시 데이터를 넣습니다. 반드시 **아래 순서대로, 한 줄씩**, 앞 명령이 끝난 걸 확인하고 다음 명령을 넣습니다. 위치는 `C:\dev\demo-campaign-hub`입니다.

| 순서 | 명령                         | 하는 일                        | 끝났다는 표시                                    |
| ---- | ---------------------------- | ------------------------------ | ------------------------------------------------ |
| 1    | `pnpm db:deploy`             | 표(테이블) 만들기              | `All migrations have been successfully applied.` |
| 2    | `pnpm db:bootstrap`          | 접근 권한·파일 저장소 설정     | 빨간 오류 없이 `PS C:\...>`로 돌아옴             |
| 3    | `pnpm db:bootstrap:accounts` | 데모 로그인 계정 3개 만들기    | `Test accounts ready:` 아래 계정 3줄이 출력됨    |
| 4    | `pnpm db:seed`               | 예시 캠페인·지원자 데이터 넣기 | 빨간 오류 없이 `PS C:\...>`로 돌아옴             |

복사용으로 같은 명령을 다시 적어 둡니다.

```
pnpm db:deploy
pnpm db:bootstrap
pnpm db:bootstrap:accounts
pnpm db:seed
```

- 1번에서 `Authentication failed`가 나오면 4단계의 비밀번호가 틀린 것입니다. `.env.local`의 두 주소를 다시 확인합니다.
- 1번에서 `Can't reach database server`가 나오면 Supabase 프로젝트 준비가 덜 끝났거나 주소가 틀린 것입니다. 몇 분 뒤 다시 하거나 주소를 확인합니다.
- 4번까지 성공하면 Supabase 왼쪽 메뉴 **Table Editor**에 `campaigns`, `profiles` 같은 표가 보입니다.

이 4개 명령은 처음 한 번만 실행합니다. 다시 실행할 일이 생기면 먼저 개발 담당자에게 물어보세요.

---

## 6단계(선택): 내 컴퓨터에서 미리 띄워 보기

배포 전에 내 PC에서 사이트가 제대로 뜨는지 볼 수 있습니다. 건너뛰고 7단계로 가도 됩니다.

```
pnpm dev
```

1. 터미널에 `Ready`가 나오면 브라우저에서 http://localhost:4000 을 엽니다. 처음 열 때는 10~30초 걸릴 수 있습니다.
2. Windows 방화벽 창이 뜨면 `허용`을 누릅니다.
3. 화면 맨 위에 "포트폴리오용 데모 사이트입니다" 띠가 보이고, 로그인 화면에서 데모 계정 버튼으로 로그인되면 성공입니다(확인 방법은 8단계와 같습니다).
4. 다 봤으면 터미널에서 `Ctrl+C`를 눌러 끕니다. "일괄 작업을 끝내시겠습니까?"가 나오면 `Y`를 입력합니다.

터미널을 닫으면 사이트도 꺼집니다. 내 PC에서 띄운 사이트는 남이 볼 수 없고, 남에게 보여 주는 주소는 7단계에서 만듭니다.

---

## 7단계: Vercel에 배포하기

Vercel은 GitHub의 소스 코드를 가져다 사이트로 띄워 주는 서비스입니다. 무료 요금제(Hobby)를 씁니다. 이 단계는 전부 웹사이트에서 합니다.

1. https://vercel.com/signup 에서 **Hobby**를 고르고 이름을 입력한 뒤 **Continue with GitHub**로 `minji823` 계정으로 가입합니다.
2. 대시보드에서 **Add New…** → **Project**를 누릅니다.
3. "Import Git Repository" 목록에서 저장소 `-` 옆의 **Import**를 누릅니다. 목록이 비어 있으면 **Install** 또는 **Adjust GitHub App Permissions**를 눌러 저장소 접근을 허용합니다.
4. **Project Name**을 `demo-campaign-hub`로 바꿉니다. 이 이름이 사이트 주소(`….vercel.app`)가 됩니다. Framework Preset은 `Next.js`로 자동 선택되고, 나머지 빌드 설정은 건드리지 않습니다.
5. **Environment Variables**를 펼칩니다. 터미널에서 `notepad .env.local`로 파일을 열고 `Ctrl+A` → `Ctrl+C`로 전부 복사합니다. Vercel의 첫 번째 **Key** 칸을 클릭하고 `Ctrl+V`를 누르면 항목들이 한꺼번에 채워집니다.
6. 붙여넣은 목록에 다음 6개가 값과 함께 있는지 확인합니다: `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `CRON_SECRET`. 값이 빈 항목은 있어도 괜찮습니다.
7. **Deploy**를 누릅니다. 3~5분 뒤 "Congratulations" 화면이 나오면 배포 완료입니다.
8. 프로젝트 화면의 **Domains**에 보이는 주소(예: `https://demo-campaign-hub.vercel.app`)가 데모 사이트 주소입니다. 메모장에 적어 둡니다.

배포가 빨간색 **Error**로 끝나면 화면의 로그(Build Logs) 마지막 부분을 캡처해 개발 담당자에게 보냅니다. 환경 변수를 나중에 고쳤다면 **Settings** → **Environment Variables**에서 수정한 뒤, **Deployments** 탭에서 맨 위 배포의 `⋯` → **Redeploy**를 눌러야 반영됩니다.

이후 GitHub 저장소에 새 코드가 올라오면 Vercel이 자동으로 다시 배포합니다. 따로 할 일은 없습니다.

---

## 8단계: 배포된 사이트 확인하고 주소 전달하기

7단계에서 받은 주소를 브라우저에서 열고 아래 항목을 하나씩 확인합니다.

- [ ] 화면 맨 위에 "포트폴리오용 데모 사이트입니다" 띠가 보인다
- [ ] 메인 화면에 예시 캠페인들이 보인다
- [ ] 주소 뒤에 `/login`을 붙여 로그인 화면으로 간다 → **관리자** 버튼을 누르면 관리자 대시보드가 열린다
- [ ] 로그아웃 후 **입점사** 버튼을 누르면 입점사 화면이 열린다
- [ ] 로그아웃 후 **인플루언서** 버튼을 누르면 메인 화면으로 로그인된다

데모 계정을 직접 입력해 로그인해도 됩니다. 비밀번호는 세 계정 모두 `CampaignHubDemo2026!`입니다.

| 역할       | 이메일                        |
| ---------- | ----------------------------- |
| 관리자     | `demo-admin@example.com`      |
| 입점사     | `demo-brand@example.com`      |
| 인플루언서 | `demo-influencer@example.com` |

모두 확인되면 **데모 사이트 주소를 개발 담당자에게 보냅니다.** 지금 코드에는 임시 주소(`campaign-hub.example.com`)가 들어 있어서, 카톡·슬랙에 링크를 붙였을 때 뜨는 미리보기 카드가 제대로 나오지 않습니다. 개발 담당자가 주소를 바꿔 올리면 Vercel이 자동으로 다시 배포합니다.

---

## 9단계: 매일 데이터 초기화 켜기 (GitHub)

방문자가 데모 계정으로 데이터를 바꾸거나 지워도, 매일 새벽 3시(한국 시간)에 처음 상태로 되돌리도록 설정합니다. GitHub 웹사이트에서 합니다.

1. https://github.com/minji823/- 에 로그인한 상태로 들어가 위쪽 **Settings** 탭을 누릅니다.
2. 왼쪽 메뉴 **Secrets and variables** → **Actions**를 누릅니다.
3. **Secrets** 탭에서 **New repository secret**을 눌러 아래 4개를 하나씩 등록합니다. Name은 표와 똑같이 쓰고, Secret 칸에는 `.env.local`의 같은 이름 값을 **따옴표 없이** 붙여 넣습니다.

   | Name                  | Secret에 넣을 값                        |
   | --------------------- | --------------------------------------- |
   | `DATABASE_URL`        | `.env.local`의 `DATABASE_URL` 값        |
   | `DIRECT_URL`          | `.env.local`의 `DIRECT_URL` 값          |
   | `SUPABASE_URL`        | `.env.local`의 `SUPABASE_URL` 값        |
   | `SUPABASE_SECRET_KEY` | `.env.local`의 `SUPABASE_SECRET_KEY` 값 |

4. 같은 화면의 **Variables** 탭으로 옮겨 **New repository variable**을 누르고, Name `DEMO_RESET_ENABLED`, Value `true`로 저장합니다.
5. 위쪽 **Actions** 탭 → 왼쪽 목록의 **Reset demo data** → 오른쪽 **Run workflow** → 초록색 **Run workflow** 버튼을 눌러 한 번 시험해 봅니다.
6. 3~5분 뒤 목록 맨 위 항목에 초록색 체크 표시가 붙으면 성공입니다. 빨간 X가 붙으면 그 항목을 눌러 화면을 캡처해 개발 담당자에게 보냅니다.
7. 시험 실행 후 데모 사이트에 다시 들어가 8단계의 데모 로그인이 그대로 되는지 확인합니다.

GitHub는 공개 저장소에 60일 동안 새 코드가 올라오지 않으면 이 자동 실행을 멈춥니다. 멈추기 전에 GitHub가 메일을 보내니, 메일이 오면 **Actions** 탭 → **Reset demo data**에서 **Enable workflow**를 눌러 다시 켭니다.

---

## 문제가 생겼을 때

| 증상                                                       | 원인과 해결                                                                                                                                                                                       |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `…용어가 cmdlet, 함수…의 이름으로 인식되지 않습니다`       | 프로그램이 설치되지 않았거나 터미널을 새로 열지 않았습니다. 터미널을 닫고 다시 열어 봅니다. 그래도 안 되면 1단계를 다시 합니다.                                                                   |
| `이 시스템에서 스크립트를 실행할 수 없으므로…`             | 1단계 4번의 `Set-ExecutionPolicy` 명령을 다시 넣습니다.                                                                                                                                           |
| `ERR_PNPM_NO_PKG_MANIFEST` 또는 `package.json`을 찾지 못함 | 작업 폴더가 아닌 곳에서 실행했습니다. `cd C:\dev\demo-campaign-hub`를 먼저 넣습니다.                                                                                                              |
| `Authentication failed against database server`            | `.env.local`의 비밀번호가 틀렸습니다. Supabase **Project Settings** → **Database**에서 비밀번호를 영문·숫자로 새로 정하고 두 주소에 다시 넣습니다. 이미 Vercel·GitHub에 넣었다면 거기도 바꿉니다. |
| 배포된 사이트가 오류 화면만 보임                           | Vercel 환경 변수가 빠졌거나 틀렸을 가능성이 큽니다. 7단계 6번의 6개 항목을 확인하고 Redeploy합니다.                                                                                               |
| 며칠 뒤 사이트가 갑자기 안 됨                              | Supabase 프로젝트가 일시 정지됐을 수 있습니다. Supabase에 들어가 **Restore project**를 누르고, 9단계의 매일 초기화가 켜져 있는지 확인합니다.                                                      |

이 표로 해결되지 않으면 그 단계에서 멈추고, 몇 단계 몇 번에서 막혔는지와 화면 캡처를 개발 담당자에게 보냅니다. 캡처에 비밀번호나 키(`sb_secret_…`, `postgresql://…`)가 보이면 그 부분을 가리고 보냅니다.

## 하지 말아야 할 것

- 실제 운영 중인 서비스의 Supabase 주소·키를 이 데모에 넣지 않습니다. 9단계의 매일 초기화가 그 데이터베이스를 통째로 지웁니다.
- `.env.local` 파일과 그 안의 값을 GitHub에 올리거나 남에게 보내지 않습니다. 값을 넣는 곳은 Vercel 환경 변수와 GitHub Secrets 두 곳뿐입니다.
- Supabase·Vercel·GitHub를 유료 요금제로 바꾸지 않습니다. 이 데모는 무료 요금제로 충분합니다.
- 문서에 없는 명령어(특히 이름에 `reset`이 들어간 것)를 임의로 실행하지 않습니다.
