# 온라인 부산대

부산대학교 장전캠퍼스를 웹 브라우저에서 걸어 다닐 수 있는 3D 캠퍼스입니다. three.js로 만들었습니다.

- 사이트: https://online-pnu.vercel.app
- 구성: `index.html`(앱 전체), `campus.json`(건물·길·지형), `geumjeong.json`(금정산 지형), `api/`(Vercel 서버 함수: 식단·공지·방문 통계 등)
- 배포: Vercel — `main` 브랜치에 푸시하면 자동으로 실사이트(https://online-pnu.vercel.app)에 배포됩니다

## 데이터 출처
- 지도 데이터 © OpenStreetMap 기여자 (ODbL)
- 건물 정보 일부: 브이월드(공공누리 제1유형)
- 지형 고도: AWS Terrain Tiles
- 날씨: Open-Meteo
