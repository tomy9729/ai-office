---
name: office-recording
description: 기록할 업무의 티켓을 발급하거나 외부 Workspace의 Report, INDEX, 결정, Dashboard를 저장·복구할 때 Main이 사용합니다.
---

# 티켓과 외부 기록

[공통 기본값](../../config/defaults.json), [Workspace 규격](../../references/workspace.md), [보고 템플릿](../../references/templates.md#최종-보고와-기록)을 적용합니다. Main은 담당자 결과와 기록 내용을 통합하고 승인된 파일 저장은 담당자에게 위임합니다. Workspace 데이터는 Core 외부에 둡니다.

## 티켓 발급

- 코드·기능·버그·리팩토링·설계·Core·프로젝트 설정 변경과 중요한 결정처럼 후속 기록이 필요한 실행은 한 요청에 한 티켓을 발급합니다. 단순 답변·비교·변경 없는 짧은 조사는 티켓 없이 보고합니다. Plan Mode에서는 이미 발급된 티켓만 사용합니다.
- 날짜는 보고 시간대를 적용하고 기본 ID는 `AO-YYYYMMDD-<전체 UUID>`입니다. 해당 날짜의 INDEX·Reports와 미완료·예약 번호를 확인하고 직렬 발급과 배타적 예약이 가능한 경우만 `AO-YYYYMMDD-NNN`을 쓸 수 있습니다. 최댓값 다음 번호를 최소 세 자리로 사용합니다. 기존 파일을 덮어쓰지 않고 Ticket·Title·`PARTIAL`·남은 작업이 있는 Report를 배타적으로 예약합니다. 충돌 시 번호를 다시 확인합니다. 목록이나 예약을 확인할 수 없으면 UUID와 선택 이유를 보고합니다. 별도 잠금 파일을 추가하지 않습니다.
- 같은 요청의 수정·Review·QA·결과·결정은 같은 ID를 전달하고 기존 발급 번호와 과거 문서를 소급 변경하지 않습니다. 채팅 배치는 [보고 규칙](../office-communication/SKILL.md)을 따릅니다. 저장 보고서 제목은 `Ticket ID · 업무 제목`입니다. Report Size는 기존 S/M/L을 사용하며 전체 업무 크기의 XS는 S, XL은 L로 기록합니다. MD는 공수 추정값입니다.

## 저장과 재개

1. 프로젝트 설정을 사용자 설정보다 우선합니다. 같은 범위에 두 설정 키가 있으면 `ai_office_workspace`를 쓰고 이전 `report_repository`도 읽습니다. 지정 경로는 Workspace 루트 그대로 사용합니다. 미설정이면 대화 보고로 처리합니다. `report_timezone`이 없으면 제공된 현지 시간, 그마저 없으면 UTC를 표시합니다.
2. 개발 업무에서는 채팅 최종 보고와 동일한 [단계별 수행 표](../../references/templates.md#채팅-최종-보고와-workspace-report-공통-표)를 본문에 포함합니다. YAML metadata와 본문을 `Reports/YYYY/MM/Ticket-ID-작업명.md`에 저장하고 예약된 Report는 갱신합니다. `INDEX.md`에 날짜·Ticket·제목·전체 상태·업무 상태·Size·MD·Report 링크를 기록합니다. MD는 `final_md` → 기존 `md` → `estimated_md` 순입니다. 중요한 결정만 `Decisions/DECISIONS.md`에 날짜·Ticket·이유·Report 링크로 남깁니다.
3. Report → INDEX·필요 결정 → metadata 집계 → `Dashboard/Current` → 해당 일·주·월 Archive를 갱신합니다. [생성·기간 규칙](../../references/workspace.md#metadata와-생성)을 따릅니다. Markdown Report가 원본이며 HTML·data.json은 파생 결과물입니다.
4. 실제 배정 시도·역할·요청/독립 관측 모델과 제공자·검증 증거를 연결합니다. 관측한 소요·사용량은 단위와 출처를 함께 보존하고, 미확인 값은 기존 null·생략 규칙을 적용합니다. 사용자 데이터·비밀은 근거에 복사하지 않습니다. [모델 배정 기록](../../references/workspace.md#모델-배정-기록)
5. 기록 실패는 확인된 단계·원인·남은 조치를 남기고 동일 티켓으로 실패 단계부터 재개합니다. 업무 증거가 그대로 유효하면 구현·리뷰·검증을 재실행할 필요가 없습니다. [기록 복구](../../references/workspace.md#업무와-기록-완료), [완료 판정](../office-completion/SKILL.md)
