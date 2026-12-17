# AI Office Workspace

Core는 운영 규칙과 범용 템플릿·generator다. Workspace는 실제 Reports·Decisions·INDEX·Dashboard 기록 공간이다. 프로젝트 코드·도메인 지식은 별도 Project Repository / Project Knowledge에 둔다. Core Git에 실제 기록·통계·회사 정보·PC 절대 경로를 넣지 않는다.

```text
<Workspace>/
├─ Dashboard/
│  ├─ Current/index.html, data.json
│  └─ Archive/
│     ├─ Daily/YYYY/MM/YYYY-MM-DD.html
│     ├─ Weekly/YYYY/YYYY-Www.html
│     └─ Monthly/YYYY/YYYY-MM.html
├─ Reports/YYYY/MM/Ticket-ID-작업명.md
├─ Decisions/DECISIONS.md
├─ INDEX.md
├─ README.md
└─ AI Office 운영 안내.md
```

설정은 프로젝트의 ai_office_workspace 또는 report_repository, 없으면 사용자의 ai_office_workspace 또는 report_repository 순서로 확인한다. report_repository는 호환 alias이며 지정 루트에 폴더를 자동으로 붙이지 않는다. 기록 공간이 없으면 대화의 보고로 충분하다. 환경별 경로는 해당 AGENTS.md에만 둔다.

## Size와 MD

| Size | 기준 |
|---|---|
| S | 작고 명확한 단일 변경 |
| M | 여러 파일 또는 여러 역할이 필요한 일반 작업 |
| L | 넓은 영향 또는 조사·구현·리뷰·QA 등 여러 단계 |

Size는 업무 범위·투입 규모이며 난이도·모델 역량·직급이 아니며 위험과 독립적으로 판단한다. 어려운 단일 변경도 S, 많은 단순 반복 변경도 M/L일 수 있다.

MD(Man-Day)는 업무의 상대적 작업량을 사람 기준 공수로 환산한 추정치다. wall-clock·Agent 실행 시간·Token 사용량과 같지 않고 모델 성능으로 환산하지 않는다. 회계·인사 평가용 값으로 취급하지 않는다.

가이드: 0.1(작은 확인·문구), 0.25(작은 단일 파일·제한 검증), 0.5(소규모 변경), 1.0(하루 규모 일반 작업), 1.5~2.0(여러 파일·역할·리뷰·검증), 3.0 이상(넓은 영향·여러 단계). 고정 공식이 아니다. 조사·파일 수·영향·구현량·테스트·Review·QA·결정 복잡도·외부 의존성·재작업 가능성을 함께 고려한다. 같은 Size도 MD가 다를 수 있다.

시작 시 estimated_md를 Plan과 Report에 기록하고 종료 시 필요하면 final_md로 보정한다. 차이가 크면 이유를 짧게 적을 수 있으나 모든 작업에 variance 설명을 강제하지 않는다. INDEX는 final_md, 기존 md 호환값, estimated_md 순서로 사용한다. 알 수 없는 값은 null 또는 생략하고 과거 값을 추정하지 않는다.

## metadata와 생성

Report 상단 YAML은 ticket, title, date, status, work_status, size, estimated_md, final_md, project, type, agents, models와 선택 필드 recording_issue, model_assignments를 사용한다. 본문은 기존 구조를 유지한다. status는 기록을 포함한 전체 상태, work_status는 업무 상태이며 COMPLETED/PARTIAL/BLOCKED다. work_status 누락·null은 UNKNOWN이고 과거 status에서 추정하지 않는다. recording_issue는 확인된 기록 실패 단계·이유를 짧은 문자열로 저장하며 생략·빈 문자열·공백만 있는 문자열·null은 JSON null로 정규화한다. 파생 JSON schema_version은 2다. date는 report_timezone의 YYYY-MM-DD, MD는 음수가 아닌 숫자다. agents/models는 실제 참여 역할과 확인된 실제 모델을 배열로 기록한다. model_assignments의 관측 모델은 파생 JSON의 models에 중복 없이 합친다. 요청 모델은 requested_model에 별도로 기록한다. type: core는 Core 개선 집계에 사용한다. 구체 예시는 [templates.md](templates.md)를 따른다.

흐름: 업무 수행 → Report 저장 → INDEX·필요한 Decision 갱신 → generator 실행 → Current 및 해당 일·주·월 Archive 갱신. Markdown만 원본이며 data.json과 HTML은 파생 결과물이다. Report가 없거나 과거 metadata가 빠져도 오류 없이 별도 표시하거나 해당 지표에서 제외한다. 없는 MD를 0으로 간주하거나 분모에 넣어 평균을 낮추지 않는다. 업무당 평균은 final_md 우선, 기존 md 호환값, estimated_md 순서로 값이 있는 업무만 분모에 넣는다. Decision은 기존 날짜·Ticket·Report 링크의 Markdown 기록에서 읽으며 임의 날짜를 만들지 않는다.

생성 명령은 `python scripts/generate_dashboard.py --workspace <Workspace> --timezone <report_timezone>`이다. `--date YYYY-MM-DD`는 Archive의 일·주·월 기준일만 선택하며 Current와 data.json은 항상 선택 timezone의 현재일을 기준으로 최신 기록을 집계한다. 과거 날짜를 지정하면 그 날짜의 Archive만 갱신하고 현재일 Archive를 추가 생성하지 않는다. timezone 기본은 UTC이며 환경에서 날짜 기준을 명시하는 것을 권장한다. Python 표준 라이브러리로 생성하고 별도 서버·DB·watcher·SPA·websocket은 만들지 않는다.

실행 환경은 Python 3.9 이상과 선택한 timezone의 ZoneInfo 데이터가 필요하다. 시스템 timezone 데이터나 환경에 이미 설치된 `tzdata`를 사용하며 generator가 자동 설치하지 않는다. 데이터가 없으면 명확한 오류로 중단하므로 실행 환경에 timezone 데이터를 제공한다.

generator의 YAML 지원 범위는 flat scalar와 `agents`/`models`의 scalar block list(`  - Role`), 빈 목록 `[]`, null/생략이다. `model_assignments`에는 한 줄 JSON 배열을 허용한다. JSON 방식 double-quote escape와 single-quote의 `''` escape를 지원한다. colon 뒤 공백이나 hash comment와 혼동될 문자열은 따옴표로 감싼다. 나머지 필드에서 중첩 구조와 값이 있는 inline 배열은 지원하지 않으며 anchors, tags, multiline scalar도 지원하지 않는다. 지원하지 않는 형식·중복 키·잘못된 날짜/상태/Size/MD/모델 배정은 Report 상대 경로와 오류를 표시하고 중단한다. 모든 파싱·렌더링이 성공하기 전에는 기존 Dashboard를 교체하지 않으며 원본 Markdown은 수정하지 않는다. 파일은 각각 임시 파일 작성 후 atomic replace한다.

## 모델 배정 기록

정책 검증 후 생성 또는 후속 요청한 배정을 순서대로 한 번씩 기록한다. 같은 배정의 실제 모델과 작업 결과가 확인되면 해당 객체를 갱신한다. 배열은 생략하거나 `null` 또는 `[]`로 둘 수 있다. 내용이 있으면 `ticket`이 필요하다.

```yaml
ticket: AO-example
model_assignments: [{"assignment_id":"A1","role":"Explorer","task_type":"find_file_or_code","mapping_tier":"T2","base_tier":"T2","selected_tier":"T2","action":"spawn","requested_model":"example-model","actual_model":null,"reasoning_effort":"low","reason":"지정한 파일 위치 확인","promotions":[],"exception":null,"status":"success","retry_of":null,"provider_family":"codex","difficulty":"S","elapsed_ms":1200,"trigger_reason":"initial_assignment","policy_version":2,"usage":{"output_tokens":0},"usage_sources":{"output_tokens":"runtime"},"test_outcome":"not_run"}]
```

| 필드 | 기록 기준 |
|---|---|
| `assignment_id` | 티켓 내 고유한 영문·숫자·밑줄·하이픈·점 식별자. 파생 데이터의 작업 ID는 `<ticket>/<assignment_id>` |
| `role`, `task_type` | 실제 맡긴 역할과 [정책](model-selection.md)의 작업 유형 ID. 미등록 유형은 실제 유형 이름을 사용 |
| `mapping_tier`, `base_tier`, `selected_tier` | 정책 원본과 일치하는 등록 작업의 고정 매핑(T1–T5, 미등록은 `null`), 예외·승급 이전에 해석한 기본 계층, 최종 검증된 계층 |
| `action` | 새 생성은 `spawn`, 기존 에이전트 후속 요청은 `followup` |
| `requested_model`, `actual_model`, `reasoning_effort` | 순서대로 검증한 프로필의 요청 모델, 독립 관측한 실제 모델, 프로필에 지정한 effort. 확인되지 않은 값은 각각 `null` |
| `reason`, `exception` | 짧은 선택 사유와 예외 분류. `composite`, `user_model`, `user_tier`, `high_risk`, `similar`, `default`, 해당 사항이 없으면 `null` |
| `promotions` | 승급마다 `task_type`(승급 이전 유형), `from_tier`, `to_tier`, `reason`, `evidence`, `reused_result`(boolean). 승급이 없으면 `[]` |
| `status`, `retry_of` | 확인된 작업 결과 `success`, `failure`, `unknown`. 재시도는 같은 배열의 앞선 `assignment_id`, 첫 배정은 `null` |
| `usage` | 실제 관측값만 `{"output_tokens":0}`처럼 이름과 유한한 0 이상 숫자로 기록. 비용을 사용할 때는 `cost_usd`처럼 단위를 이름에 포함. 미확인이면 생략 |
| `provider_family` | 실제 시도 대상이 확인된 제공자 계열의 식별자. 예를 들어 `codex`, `claude`, `gemini` |
| `difficulty` | 배정 당시 업무 난이도 `XS`, `S`, `M`, `L`, `XL`. Report의 Size는 독립 지표 |
| `elapsed_ms` | 해당 시도에서 측정한 경과 밀리초. 유한한 0 이상 숫자 |
| `trigger_reason`, `transition_reason` | 실행을 시작한 계기와 전환이 있었다면 그 사유를 식별자로 기록. 예를 들어 `initial_assignment`, `followup`, `quota`, `insufficient_result` |
| `policy_version` | 배정에 적용한 양의 정수 정책 버전. 예를 들어 `2` |
| `usage_sources` | `usage`의 관측 지표별 출처 식별자. 예를 들어 `{"output_tokens":"runtime","cost_usd":"billing"}` |
| `test_outcome`, `review_outcome` | 해당 시도에 귀속되는 확인된 테스트·리뷰 결과 `pass`, `fail`, `not_run`, `unknown`. 여러 단계 결과는 실패가 하나라도 있으면 `fail`을 기록 |

제공자 계열부터 테스트·리뷰까지 새 필드는 선택 사항이며 생략하거나 `null`로 둘 수 있다. 식별자는 ASCII 소문자로 시작하며 소문자·숫자·밑줄·하이픈을 포함해 64자까지 허용한다. 버전의 최대값은 9,007,199,254,740,991이다. 모델 이름, 요청 인자 또는 성공 여부만으로 실제 모델·제공자·사용량을 추정하지 않는다. 재사용한 모델이 이전 생성에서 독립 관측된 경우 해당 관측값을 사용할 수 있다. 직접 실행한 명령이나 계획 단계의 후보는 배정에 넣지 않는다. 확인된 제공자 측 또는 런타임의 시작 전 실패는 실패한 시도로 기록할 수 있다. 프롬프트 원문, 코드·출력 원문, 비밀값 및 제공자 인스턴스 식별자는 실행 기록에 넣지 않는다.

Report에서 각 재시도는 새 `assignment_id`를 부여하고 가능하면 바로 앞 시도를 `retry_of`로 가리킨다. T3 요청의 `routing.assignmentId`는 같은 논리 배정의 재시도에 계속 사용한다. 독립된 후속 요청의 `retry_of`는 `null`이다. 같은 시도의 관측값을 나중에 확인하면 기존 객체를 갱신한다.

## Interactive Operations Console

HTML Dashboard의 목적은 브라우저의 레이아웃·시각화·상태 관리·상호작용을 활용하여 AI Office 데이터를 탐색·분석하는 운영 UI를 제공하는 것이다. 정적 보고서처럼 모든 정보를 한 화면에 나열하지 않는다. 첫 화면은 간결하게, 필요한 정보는 깊게 탐색하게 구성하며 기록이 늘어도 검색·정렬·필터·페이지 이동으로 사용할 수 있어야 한다.

단일 HTML 안에서 Overview(주요 KPI·Completion·Workload Trend·Project Workload·최근 업무·주요 결정), Analytics(MD·Estimated vs Final·Project·Size·Role·Model), History(전체 업무·Decision Timeline·Core Changes), Health(Metadata·MD·Ticket·Project·Size Coverage) view를 전환한다. 모든 업무 차트와 목록은 같은 Project·전체 상태·업무 상태·Size·Role·Model·날짜 범위·검색 상태를 사용한다. 차트/legend 클릭과 키보드 Enter/Space는 같은 필터를 변경하고 chip으로 적용 조건과 제거 동작을 표시하며 한 번에 초기화할 수 있다. 날짜 trend는 날짜 선택을 목록으로 연결한다. Health의 미기록 선택도 해당 업무 목록으로 연결한다. Decision에 업무 관계를 추정하지 않으며 기간·날짜만 적용한다고 표시한다.

브라우저에서 집계하고 SVG donut·trend·Estimated/Final scatter와 업무 상세 dialog를 제공한다. null MD는 미기록이고 0은 기록된 값이다. 평균·차이 분석은 실제 값이 있는 업무만 계산한다. Metadata Coverage는 frontmatter 존재 여부이며 모든 필드의 완전성을 뜻하지 않는다. Role/Model 참여 횟수는 해당 목록이 있는 업무 수이며 요청 모델이나 미확인 모델을 집계하지 않는다. 원본 Markdown은 textContent로 표시하고 JSON은 script 종료 태그를 안전하게 escape한다. 외부 CDN·fetch·서버·새 framework 의존 없이 file:// 및 offline 실행을 유지한다. library 금지 자체가 목표는 아니며 표현력·유지보수성의 실익이 있다면 정적 asset bundle을 고려한다.

Analytics의 제공자별 실행은 필터에 맞는 Report를 기준으로 시도·종료 결과, 실제 경과 시간의 평균과 관측 수, 테스트·리뷰 결과, 지표·출처별 사용량 합계와 관측 수를 보여준다. 재시도와 후속 요청은 시도 수에 포함하며, 같은 Report 안에서 `retry_of`로 이어진 마지막 기록을 하나의 종료로 계산한다. 종료 비중은 생성으로 시작한 묶음 중 최종 제공자와 성공·실패를 확인한 건만 분모에 포함한다. 세 계열이 같은 우선순위로 적격일 때의 현재 T3 최초 배정 정책 비중(Codex 35%, Claude 40%, Gemini 25%)도 표시한다. 미기록 제공자·사용량 출처는 따로 표시하며 단위가 다른 지표나 출처는 합치지 않는다.

Analytics의 Model Selection은 현재 기간과 필터로 선택한 Report의 배정을 집계한다. 계층별 배정·실패·재시도·결과 미확인 수는 각 배정의 최종 계층 기준이다. 실제 모델별 호출 수와 작업 유형별 실제 모델 사용은 독립 관측한 실제 모델이 있는 `spawn`만 센다. 생성에서 요청한 모델, 실제 모델 미확인 생성, `followup`은 별도로 표시한다. 과거 `models` 목록은 기존 Model Usage에 계속 표시한다.

매핑 준수율은 고정 매핑이 있는 등록 유형에서 확인하며 최종 계층과 매핑이 같은 배정 수를 판정 대상 배정 수로 나눈다. 기록된 사용자 지정·고위험·복합 배정·승급은 예외로 별도 집계하며 미등록 유형은 유형별 표에서 확인할 수 있다. 계층 변경 수는 고정 매핑에서 기본 계층 또는 기본 계층에서 최종 계층이 달라졌거나 승급이 기록된 배정 수다. 승급 수는 기록된 승급 객체의 개수다. 과거 Report의 배정 누락은 업무별 기록률에 반영하며 준수율과 호출 수를 추정하지 않는다. 업무 상세에서 사용량을 포함한 관측과 선택 근거를 확인할 수 있다.

상태는 URL hash에 기록하여 view·필터·정렬·페이지를 유지하고 브라우저 뒤로/앞으로 이동을 지원한다. localStorage는 필수가 아니다. interaction은 진행 중/미완료 업무, 프로젝트 집중, 업무량 변화, Role/Model 사용, 높은 MD 업무, 중요한 결정, 기록 품질 질문 중 하나에 더 빠르게 답할 때 추가한다. 실시간 Agent 상태는 수집하지 않는다.

Archive는 Daily 하루 하나, Weekly ISO 주 하나, Monthly 월 하나로 갱신한다. 선택한 기간 view로 열리고 전체 탐색에서도 해당 기간 종료일 이후 날짜의 업무·결정은 제외한다. 날짜 미기록은 전체 탐색에서 별도로 유지하며 과거 값을 추정하지 않는다. Current는 최신 전체 기록을 유지한다. Python 검증은 `python -m unittest discover -s scripts`, 브라우저 상태/interaction 최소 검증은 `node scripts/check_dashboard.cjs`로 실행한다.


## 기존 기록 이동

환경별 기존 AI Office 폴더만 대상으로 원본·대상 경로 containment를 확인한다. 대상이 있으면 덮어쓰지 않고 충돌을 보고한다. 이동 전후 파일 목록·해시·주요 파일 존재를 확인하고 프로젝트/개인 지식 폴더는 수정·이동하지 않는다. 혼합 README는 원본을 보존하고 Workspace 색인과 상위 참고자료 색인으로 분리한다. 기존 Report·Decision·INDEX의 상대 링크는 같은 내부 구조를 유지한다. 과거 metadata·Ticket을 임의로 채우지 않는다.

## 업무와 기록 완료

전체 상태 필터·완료율은 status 기준이며 업무 상태 필터는 work_status 기준이다. 업무가 COMPLETED일 때만 전체 PARTIAL은 `업무 완료 · 기록 미완료`, BLOCKED는 `업무 완료 · 기록 차단`으로 표시한다. 목록은 구분 문구, 상세는 구분 문구와 recording_issue에 기록된 이유를 textContent로 표시한다. 이유가 없으면 원인을 만들지 않으며 UNKNOWN·업무 미완료에서 기록 상태를 역산하지 않는다.

기록 순서는 Report → INDEX·필요한 Decision → Dashboard다. 실패하면 업무 상태를 보존하고 전체 상태를 PARTIAL/BLOCKED로 저장하며 확인된 실패 단계·이유를 recording_issue에 남긴다. INDEX·본문에도 실제 상태와 필요한 다음 조치를 반영한다.

재개는 같은 티켓·Report·INDEX 행을 갱신하고 실패한 단계부터 진행한다. 이미 성공한 단계는 필요한 변경이 없으면 반복하지 않는다. 업무 결과가 바뀌지 않았다면 구현·리뷰·검증을 반복하지 않는다. Decision도 같은 결정을 중복 추가하지 않는다.

Dashboard 생성 직전 Report·INDEX에 전체 완료 예정 값을 반영하고 해결된 recording_issue를 생략하거나 null로 지운다. 생성 성공 후에만 전체 완료를 선언한다. 생성 실패 시 전체 PARTIAL/BLOCKED와 실패 이유를 복구하며 업무 상태는 보존한다. 복구 저장도 실패하면 대화에 실제 결과와 기록 불일치를 명시한다. generator는 원본 Report·INDEX·Decision을 수정하지 않는다. 재생성은 같은 기간의 기존 출력 파일을 갱신하며 티켓이나 Report를 새로 만들지 않는다.

Dashboard Current Analytics reads optional operator ledger snapshots from an absolute
`--routing-state-directory` or `AI_OFFICE_ROUTING_STATE_DIRECTORY` (CLI takes precedence).
`routing_attempts` joins decisions, guard, dispatchClaim, receipts and outcomes by decision ID.
Attempt zero is initial. Only an outcome profile supplies the actual model. Missing
evidence stays null. Brand probabilities are forecasts. The ledger covers the whole
configured directory independently of report filters. Archives retain report-period scope.
Host receipts expose only acceptedAt. Outcomes may supply executionState (before_start, partial, unknown, completed).
Authenticated execution fields require Node and AI_OFFICE_ROUTING_EVIDENCE_PUBLIC_KEY. Invalid or unavailable evidence leaves receipt and actual model fields empty.
