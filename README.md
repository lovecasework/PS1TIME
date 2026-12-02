# PS1TIME

국립부경대학교 사회복지학과(전공) 교원 시간표 작성 앱입니다. 관리자 승인 후 이용할 수 있고, 교원과 강사는 과목과 시간을 선택하면 전체 시간표에서 함께 확인됩니다.

## 기본 계정

- 관리자 ID: `PS1`
- 관리자 비밀번호: `10041005`
- 교원/강사 비밀번호 규칙: 숫자 8자리

## 주요 기능

- 교원/강사 신규가입 및 관리자 승인
- 관리자 사용자 강제 탈퇴
- 로그인 화면과 가입 화면의 비밀번호 보기 버튼
- 기존 비밀번호 확인 후 새 비밀번호 변경
- 비밀번호 분실 요청 및 관리자 비밀번호 확인
- 관리자 전체 비밀번호 조회, 사용자 검색, 개별/전체 보기와 숨기기
- 이전 학기 기록 조회, 읽기 전용 시간표/과목 목록, 학기별 엑셀 저장
- 학기별 과목 관리와 엑셀 업로드
- 학부, 일반 대학원, 글로벌정책대학원 과목 구분
- 월요일부터 토요일, 09:00부터 23:00까지 전체 시간표 표시
- Firebase Realtime Database REST API 사용
- Vercel 정적 배포 지원

## Firebase 설정

현재 설정 파일은 `firebase-config.js`입니다.

```js
window.PS1TIME_CONFIG = {
  databaseURL: "https://ps1time-default-rtdb.firebaseio.com",
  useRemoteDatabase: true,
};
```

Firebase 콘솔의 Realtime Database URL이 다르면 `databaseURL`만 실제 주소로 바꾸면 됩니다. 로컬 테스트만 하려면 주소 뒤에 `?local=1`을 붙여 실행할 수 있습니다.

## Firebase 다운로드 최소화 방식

- Firebase SDK를 사용하지 않고 REST API만 사용합니다.
- 실시간 리스너를 열지 않습니다.
- 로그인, 새로고침, 저장 직후에만 데이터를 한 번 읽습니다.
- 저장 시 변경된 노드만 `PUT`, `PATCH`, `DELETE`로 씁니다.
- 마지막 데이터는 브라우저 `localStorage`에 캐시합니다.
- 엑셀 파서 SheetJS는 관리자 엑셀 업로드 시점에만 CDN에서 동적으로 불러옵니다.

## 엑셀 업로드 열 이름

관리자 업로드는 과목 목록 파일과 확정 시간표 파일을 모두 인식합니다. 확정 시간표 파일에 `교원/강사`, `요일`, `시작`, `종료` 열이 있으면 과목과 등록 시간표를 함께 저장합니다.

- 과목명: `과목명`, `교과목명`, `subject`, `title`, `name`
- 구분: `구분`, `과정`, `category`, `type`
- 교원/강사: `교원/강사`, `교원`, `교수`, `강사`, `담당교수`, `teacher`, `professor`, `instructor`
- 학년: `학년`, `grade`, `year`
- 과목코드: `과목코드`, `코드`, `code`
- 분반: `분반`, `section`
- 요일: `요일`, `day`
- 시작/종료: `시작`, `시작시간`, `종료`, `종료시간`, `start`, `end`
- 강의실: `강의실`, `강의실명`, `room`, `classroom`
- 메모: `메모`, `비고`, `memo`, `note`

구분 값은 `학부`, `교양`, `일반 대학원`, `글로벌정책대학원` 중 하나로 정리됩니다. 시간은 `14:00`, `14:00:00`, `14시`, `1400` 형식을 인식합니다.

## Vercel 배포

GitHub 저장소 `https://github.com/lovecasework/PS1TIME`에 이 폴더의 파일을 올린 뒤 Vercel에서 아래처럼 연결하면 됩니다.

게시 팀은 `50325-s-projects`를 사용합니다. Firebase는 기존 `ps1time` 프로젝트의 `ps1time-default-rtdb`를 유지합니다.

현재 배포는 Vercel CLI로 수행합니다. GitHub 자동 배포를 연결하려면 Vercel에 연결된 GitHub 계정에 `lovecasework/PS1TIME` 저장소의 관리자 또는 쓰기 권한이 필요합니다.

```sh
npx vercel deploy --prod --scope 50325-s-projects --project ps1time
```

- Framework Preset: Other
- Build Command: 비움
- Output Directory: `.`

## 이전 학기 기록

`이전 학기 기록` 메뉴에는 현재 학기를 제외하고 Firebase에 저장된 학기가 표시됩니다. 학기를 선택하면 해당 학기의 시간표, 등록 목록, 과목 목록을 확인하고 엑셀로 저장할 수 있습니다. 학기 선택 목록은 사용자 지정 학기도 포함합니다. 새 학기를 만들 때 기존 학기 ID와 다른 ID로 저장해야 이전 자료가 유지됩니다. 이미 삭제되거나 덮어쓴 자료는 이 화면에서 복원되지 않습니다.

## 보안 메모

요구사항상 관리자가 교원 비밀번호를 확인할 수 있도록 비밀번호가 데이터베이스에 저장됩니다. 이 방식은 소규모 내부 운영에는 단순하지만 공개 서비스 보안 기준으로는 안전하지 않습니다. 실제 공개 운영 규모가 커지면 Firebase Authentication, Cloud Functions, 관리자 전용 권한 규칙, 비밀번호 재설정 링크 방식으로 바꾸는 것을 권장합니다.
