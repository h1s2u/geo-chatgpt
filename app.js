// === 설정 ===
const API_ENDPOINT = "/api/fetch"; // Vercel: /api/fetch.js

// 매경/MBN 도메인 판별
function isMaeil(url) {
  try {
    const d = new URL(url).hostname.replace(/^www\./, "");
    return /(^|\.)mk\.co\.kr$/.test(d) || /(^|\.)m\.mk\.co\.kr$/.test(d) || /(^|\.)mbn\.co\.kr$/.test(d);
  } catch { return false; }
}
function domainOf(url){
  try{ return new URL(url).hostname.replace(/^www\./,''); }catch{ return ""; }
}

// 문장 분리(간단 버전)
function splitSentences(text) {
  const lines = text.split(/\n+/).map(s=>s.trim()).filter(Boolean);
  const s = [];
  lines.forEach(line=>{
    if (/^(\s*[-*]|\d+\.)\s/.test(line) || /^#{1,6}\s/.test(line) || /^```/.test(line)) s.push(line);
    else (line.split(/(?<=[\.?!])\s+(?=[가-힣A-Za-z0-9\[])/g).forEach(p=>{ if(p.trim()) s.push(p.trim()); }));
  });
  return s;
}

// T(인용 방식) 스코어
function scoreCitationType(anchor, sentenceText) {
  const hasTitle = (anchor||"").trim().length >= 10;
  const hasQuote = /["“”'‘’「」『』]/.test(sentenceText||"");
  if (hasTitle && hasQuote) return 1.0;
  if (hasTitle) return 0.8;
  return 0.6;
}
// P(위치) 스코어
function scorePosition(idx, total) {
  const r = total<=1 ? 0 : (idx/(total-1));
  if (r<=0.30) return 1.0;
  if (r<=0.70) return 0.6;
  return 0.3;
}
// F(빈도) 스코어: 20개 링크 = 100점 캡
function scoreFrequency(n, maxCap=20){ return (Math.min(n,maxCap) / maxCap) * 100; }

// 노출도 계산 (F/P/T)
function computeExposure(sentences, located){
  if(!located.length) return {F:0,P:0,T:0,Score:0};
  const F = scoreFrequency(located.length);
  let pSum=0, tSum=0;
  located.forEach(item=>{
    const pos = Math.max(0, Math.min(item.position, sentences.length-1));
    const sText = sentences[pos] || "";
    const P = scorePosition(pos, sentences.length) * 100;
    const T = scoreCitationType(item.anchor, sText) * 100;
    pSum += P; tSum += T;
  });
  const P = pSum/located.length, T = tSum/located.length;
  const Score = Math.round(F*0.35 + P*0.20 + T*0.20);
  return {F:Math.round(F), P:Math.round(P), T:Math.round(T), Score};
}

// DOM에서 어시스턴트 응답/링크 추출 (ChatGPT 공유 페이지 휴리스틱)
function parseChatGPTShare(html) {
  // 1) DOM 파싱
  const doc = new DOMParser().parseFromString(html, "text/html");

  // 공유 페이지는 main/article 내에 메시지 블록이 있고, role=assistant인 메시지가 있음.
  // 구조 변화에 대비하여 안전하게 넓게 수집 후 어시스턴트 블록 우선.
  const assistantBlocks = [
    ...doc.querySelectorAll('[data-message-author-role="assistant"]'),
    ...doc.querySelectorAll('article section, main section, main div')
  ];

  // 2) 텍스트 본문 후보(가장 긴 것을 채택)
  let bestEl=null, bestLen=0;
  assistantBlocks.forEach(el=>{
    const txt = el.textContent || "";
    if (txt.trim().length>bestLen) { bestLen = txt.trim().length; bestEl = el; }
  });

  // 최종 컨테이너
  const container = bestEl || doc.body;

  // 3) 프롬프트 텍스트(있으면)
  // 공유 페이지 상단/직전의 user 메시지를 찾아본다(없으면 빈 문자열)
  let promptText = "";
  const userEl = doc.querySelector('[data-message-author-role="user"]');
  if (userEl) promptText = userEl.textContent?.trim() || "";

  // 4) 링크 수집: 컨테이너 내 모든 외부 링크
  const aTags = [...container.querySelectorAll('a[href^="http"]')];
  // 중복 제거 & 추정 앵커
  const uniq = new Map();
  aTags.forEach(a=>{
    const url = a.getAttribute("href");
    if (!uniq.has(url)) uniq.set(url, { url, anchor: (a.textContent||"").trim() });
  });
  const links = [...uniq.values()];

  // 5) 문장화(어시스턴트 텍스트)
  const answerText = container.textContent?.trim() || "";
  const sentences = splitSentences(answerText);

  // 6) 링크 위치 매핑(첫 등장 문장 인덱스)
  const located = links.map(l=>({ ...l, position: null }));
  sentences.forEach((s, idx)=>{
    located.forEach(item=>{
      if (item.position!==null) return;
      if (s.includes(item.url) || (item.anchor && s.includes(item.anchor))) {
        item.position = idx;
      }
    });
  });
  located.forEach(x=>{ if(x.position==null) x.position = sentences.length-1; });

  return { promptText, answerText, sentences, citations: located };
}

// 렌더링
function renderTable(sentences, citations){
  const tbody = document.querySelector("#citTable tbody");
  tbody.innerHTML = "";
  citations.forEach((c,i)=>{
    const pos = Math.max(0, Math.min(c.position, sentences.length-1));
    const sText = sentences[pos] || "";
    const tScore = Math.round(scoreCitationType(c.anchor, sText) * 100);
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${i+1}</td>
      <td><a href="${c.url}" target="_blank" rel="noopener">${c.url}</a>${isMaeil(c.url)?' <b style="color:#79e3a2">[매경]</b>':''}</td>
      <td>${c.anchor || '<span class="muted">—</span>'}</td>
      <td>${pos}</td>
      <td>${tScore}</td>
      <td>${domainOf(c.url)}</td>
    `;
    tbody.appendChild(tr);
  });
}

function renderExposure(exp){
  document.getElementById("F").textContent = exp.F;
  document.getElementById("P").textContent = exp.P;
  document.getElementById("T").textContent = exp.T;
  document.getElementById("Score").textContent = exp.Score;
}

// 상태 저장(브라우저)
function saveLast(run){
  localStorage.setItem("geo_last", JSON.stringify(run));
}
function loadLast(){
  try{ return JSON.parse(localStorage.getItem("geo_last")||"null"); }catch{ return null; }
}

// 이벤트: 크롤링 & 분석
document.getElementById("goBtn").addEventListener("click", async ()=>{
  const shareUrl = document.getElementById("shareUrl").value.trim();
  const topic = document.getElementById("topic").value;

  if(!shareUrl || !/^https?:\/\/chatgpt\.com\/share\//.test(shareUrl)){
    alert("ChatGPT 공유 링크(https://chatgpt.com/share/...)를 입력하세요.");
    return;
  }

  try{
    // 서버리스 프록시를 통해 HTML 가져오기(클라이언트 → 우리 API → ChatGPT)
    const res = await fetch(`${API_ENDPOINT}?url=${encodeURIComponent(shareUrl)}`);
    if(!res.ok){ throw new Error(`fetch failed: ${res.status}`); }
    const html = await res.text();

    // 파싱
    const parsed = parseChatGPTShare(html);

    // 자동 채우기(필요 시)
    if(parsed.promptText && !document.getElementById("prompt").value.trim()){
      document.getElementById("prompt").value = parsed.promptText;
    }
    if(parsed.answerText && !document.getElementById("answer").value.trim()){
      document.getElementById("answer").value = parsed.answerText;
    }

    // 노출도 계산
    const exposure = computeExposure(parsed.sentences, parsed.citations);

    // 렌더
    renderTable(parsed.sentences, parsed.citations);
    renderExposure(exposure);

    // 저장
    const run = {
      createdAt: Date.now(),
      topic, shareUrl,
      prompt: document.getElementById("prompt").value.trim() || parsed.promptText,
      answer: document.getElementById("answer").value.trim() || parsed.answerText,
      citations: parsed.citations,
      sentencesCount: parsed.sentences.length,
      exposure
    };
    saveLast(run);

  }catch(err){
    console.error(err);
    alert("가져오기에 실패했습니다. 공유 링크가 공개인지, 네트워크/CORS 문제가 없는지 확인하세요.");
  }
});

// 수동 재계산
document.getElementById("recalcBtn").addEventListener("click", ()=>{
  const answer = document.getElementById("answer").value.trim();
  if(!answer){ alert("응답 본문이 비어 있습니다."); return; }
  const sentences = splitSentences(answer);

  // 수동 재계산은 링크 재추출
  const tempDiv = document.createElement("div");
  tempDiv.innerHTML = answer;
  const mdLinks = [...answer.matchAll(/\[([^\]]{0,200})\]\((https?:\/\/[^\s)]+)\)/g)].map(m=>({anchor:m[1]||"", url:m[2]}));
  // HTML 앵커도 허용
  const aTags = [...tempDiv.querySelectorAll('a[href^="http"]')].map(a=>({anchor:a.textContent||"", url:a.getAttribute("href")}));
  const uniq = new Map();
  [...mdLinks, ...aTags].forEach(l=>{ if(!uniq.has(l.url)) uniq.set(l.url, l); });
  const links = [...uniq.values()];
  const located = links.map(l=>({ ...l, position: null }));
  sentences.forEach((s,idx)=>{
    located.forEach(item=>{
      if(item.position!==null) return;
      if(s.includes(item.url) || (item.anchor && s.includes(item.anchor))) item.position = idx;
    });
  });
  located.forEach(x=>{ if(x.position==null) x.position = sentences.length-1; });

  const exposure = computeExposure(sentences, located);
  renderTable(sentences, located);
  renderExposure(exposure);
});

// 초기화
document.getElementById("clearBtn").addEventListener("click", ()=>{
  document.getElementById("shareUrl").value="";
  document.getElementById("prompt").value="";
  document.getElementById("answer").value="";
  renderTable([], []);
  renderExposure({F:0,P:0,T:0,Score:0});
});

// JSON 다운로드
document.getElementById("downloadBtn").addEventListener("click", ()=>{
  const last = loadLast();
  if(!last){ alert("저장된 결과가 없습니다. 먼저 분석을 실행하세요."); return; }
  const blob = new Blob([JSON.stringify(last,null,2)], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `geo_chatgpt_${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
});
