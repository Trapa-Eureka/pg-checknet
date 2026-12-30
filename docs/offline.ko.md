# 인터넷이 없는 환경에서 쓰기

pg-checknet은 폐쇄망에서 쓸 수 있습니다. DB에는 SQL만 있으면 되고, 아래 도구도
네트워크 없이 돌아갑니다. (English: [offline.md](offline.md))

## 반입할 것

| 하려는 일 | 가져갈 것 |
| --- | --- |
| 기본 모델 사용 | 생성한 `.sql` 파일 하나 |
| 안에서 SQL 생성 | Node.js 22 이상, `npm pack pg-checknet`으로 받은 `.tgz` 하나(의존성 없음) |
| 내부 데이터로 학습 | Python 3, 이 저장소, `pip download -r training/requirements.txt`로 받은 패키지 |

`pip download`는 폐쇄망 장비와 운영체제, Python 버전이 같은 곳에서 실행해야 합니다.

```sh
npm install -g ./pg-checknet-0.2.0.tgz --offline
pip install --no-index --find-links ./wheels -r training/requirements.txt
```

## 내부 데이터로 학습하기

기본 모델은 인터넷 스팸을 찾습니다. 폐쇄망에서는 긴급 장애 신고, 잘못 올린 문서처럼
내부 예시로 학습한 모델이 더 쓸모 있습니다.

```sh
python training/train_custom.py --data tickets.csv --lang ko \
  --text 내용 --label 구분 --positive 긴급 --out urgent-ko.json
pg-checknet generate --db oracle --table TICKETS --column BODY --model ./urgent-ko.json -o score.sql
```

- 종류마다 최소 수백 건을 권합니다. 50건보다 적으면 실행을 멈춥니다.
- 오래된 한글 파일은 `--encoding cp949`를 붙입니다.
- 학습에 쓰지 않은 행으로 잰 결과가 출력됩니다. 쓰기 전에 꼭 확인하세요.

## 거부 모드를 켜기 전에

- **거부된 글이 DB 로그에 남을 수 있습니다.** Postgres는 기본 설정에서 실패한 행의
  일부를 로그에 적습니다. 민감한 글을 다룬다면 이 설정부터 확인하세요.
- **정보유출방지(DLP) 도구가 아닙니다.** 글자 몇 개만 바꿔도 통과합니다.
- 주민등록번호처럼 형식이 정해진 정보는 일반 정규식 `CHECK`가 더 정확합니다.

## 언어모델 서버 (안내만)

pg-checknet에는 언어모델 서버가 들어 있지 않고, 없어도 작동합니다. 아래 내용은
**구현하거나 시험한 것이 아니라** 서버를 붙인다면 어떻게 할지 정리한 것입니다.

`CHECK`는 서버를 호출할 수 없습니다. 네트워크 없이 항상 같은 답을 내야 하기 때문입니다.
그래서 서버는 규칙 안이 아니라 DB 옆에서 일합니다.

```
새 행 -> CHECK (즉시, 항상 작동) -> 분명한 스팸: 거부
                                 -> 점수와 함께 저장
점수가 기준에 가까운 행 -> 재검토 작업 -> 언어모델 서버 -> 라벨
라벨 -> train_custom.py -> 새 model.json -> 새 SQL
```

1. **학습용 라벨 만들기.** 서버가 기존 행에 라벨을 붙이고, 사람이 일부를 확인한 뒤
   `train_custom.py`로 작은 모델을 만듭니다.
2. **애매한 글 다시 보기.** 예약 작업이 점수가 기준에 가까운 행만 골라 서버에 묻습니다.
   서버가 꺼져도 DB는 계속 작동합니다.

고를 때 볼 것:

- **서버 프로그램.** llama.cpp, Ollama, vLLM은 모두 내부 장비에서 돌고 OpenAI 방식의
  HTTP API를 제공합니다. 이 API에 맞춰 작업을 만들면 나중에 서버를 바꿀 수 있습니다.
- **모델.** 라이선스가 용도에 맞는지, 한국어를 잘 다루는지, 가중치 파일이 메모리에
  여유 있게 들어가는지 확인합니다.
- **장비.** GPU가 없으면 작은 모델을 쓰고 밤에 돌립니다. 장비를 사기 전에 실제
  데이터로 분당 몇 건을 처리하는지 재보세요.
- **반입.** 서버 프로그램과 가중치 파일을 가져가고, 양쪽에서 체크섬을 비교합니다.
- **안전.** 글 속에 모델을 속이는 지시가 들어 있을 수 있습니다. `spam`, `normal`처럼
  정해진 답만 받고, 작업에는 다른 권한을 주지 않습니다.
