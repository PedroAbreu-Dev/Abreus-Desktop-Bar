// The renderer receives only named project totals, model totals and numeric
// completed-request observations. No command text, absolute paths or turn IDs.
function codexInsights(data, now, period = 7, day = null, project = "") {
  const from = new Date(now);
  from.setHours(0,0,0,0);
  from.setDate(from.getDate() - period + 1);
  const include = r => (day ? r.day === day : r.day >= +from && r.day <= now);
  const usage = (data?.usage || []).filter(include);
  const completed = (data?.completed || []).filter(include);
  const sum = rows => {
    const out = { tokens:0, usd:0, priced:0, unknown:0, input:0, output:0, cached:0 };
    for (const r of rows) for (const k of Object.keys(out)) out[k] += r[k] || 0;
    return out;
  };
  const group = (rows,key) => {
    const map = new Map();
    for (const r of rows) {
      if (!map.has(r[key])) map.set(r[key],[]);
      map.get(r[key]).push(r);
    }
    return map;
  };
  function delivery(rows) {
    const durations = rows.map(r => r.duration).filter(Number.isFinite).sort((a,b)=>a-b);
    const mid = Math.floor(durations.length/2), total = sum(rows);
    const median = !durations.length ? null : durations.length % 2 ? durations[mid] : (durations[mid-1]+durations[mid])/2;
    return { ...total, count:rows.length, median, perRequest:rows.length && total.priced ? total.usd/rows.length : null,
      perTokens:rows.length ? Math.round(total.tokens/rows.length) : 0 };
  }
  const doneByProject = group(completed,"project");
  const projects = [...group(usage,"project")].map(([name,rows])=>({
    name, ...sum(rows), done:doneByProject.get(name)?.length || 0,
  })).sort((a,b)=>b.tokens-a.tokens);
  const selected = r => !project || r.project === project;
  const grouped = [...group(usage.filter(selected),"model")].map(([name,rows])=>({name,...sum(rows)})).sort((a,b)=>b.tokens-a.tokens);
  const delivered = [...group(completed.filter(selected),"model")].map(([name,rows])=>({name,...delivery(rows)}))
    .sort((a,b)=>(a.perRequest ?? Infinity) - (b.perRequest ?? Infinity) || b.count-a.count);
  return { projects, total:sum(usage), count:completed.length, models:grouped, delivered,
    unknownModels:grouped.filter(r=>r.unknown).map(r=>r.name) };
}
if (typeof module !== "undefined") module.exports = { codexInsights };

function createCodexViews(ui) {
  const { box, text, note, button, amount, compact, number, date, go, refresh } = ui;
  let period = 7, day = null, filter = "", metric = "tokens", deliveryMode = true;
  const money = value => "US$ " + value.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:value > 0 && value < .01 ? 4 : 2});
  const cost = item => item.priced ? money(item.usd) + (item.unknown ? "*" : "") : "—";
  const price = item => item.perRequest == null ? "—" : money(item.perRequest) + (item.unknown ? "*" : "");
  const requests = n => number(n) + (n === 1 ? " pedido" : " pedidos");
  const elapsed = ms => {
    if (ms == null) return "—";
    const sec = Math.round(ms/1000);
    return sec < 60 ? sec + "s" : sec < 3600 ? Math.floor(sec/60) + "min " + sec%60 + "s" : Math.floor(sec/3600) + "h " + Math.floor(sec%3600/60) + "min";
  };
  const modelName = name => name === "codex-auto-review" ? "Revisão automática" :
    name.replace(/^gpt-([\d.]+)-(\w+)/,(_,v,n) => "GPT-" + v + " " + n[0].toUpperCase() + n.slice(1));
  function switcher(options, current, choose) {
    const picker = box("aiPicker");
    for (const [value,label] of options) {
      const b = button(label, () => { choose(value); refresh(); }, "");
      b.setAttribute("aria-pressed",String(current === value));
      b.setAttribute("aria-label",label);
      picker.append(b);
    }
    return picker;
  }
  function periodSelector() {
    const choices = [[1,"Hoje"],[7,"7 dias"],[30,"30 dias"]];
    if (day) choices.unshift([0,date(day)]);
    return switcher(choices,day ? 0 : period,n => { if (n) { day = null; period = n; } });
  }
  function bar(value, max, color) {
    const fill = el("i");
    fill.style.width = Math.min(100,max ? value/max*100 : 0) + "%";
    fill.style.background = color;
    return box("aiRankBar",fill);
  }
  const colors = ["var(--codex)","var(--aiLilac)","var(--aiMint)","var(--aiPeach)"];
  function stat(label,val,tip) {
    const group = box("aiStatCell", note(label), typeof val === "string" ? text(val) : val);
    if (tip) group.title = tip;
    return group;
  }
  const pricingNote = () => note("Estimativa pela API Standard em 25/12/2026. O valor em US$ não representa a cobrança do plano.");
  function partialNotes(d) {
    if (d.unknownModels.length) return [note("* Sem tarifa para " + d.unknownModels.map(modelName).join(", ") + ". Os valores afetados são parciais.")];
    if (d.delivered.some(r => r.unknown)) return [note("* Estimativa parcial por falta de tarifa em uma ou mais etapas.")];
    return [];
  }
  function projectView(data) {
    const d = codexInsights(data,Date.now(),period,day);
    const top = box("aiHeading",text("Projetos do Codex","aiSectionTitle"),periodSelector());
    if (!d.projects.length) return [top, note("Nenhum uso do Codex neste período. Selecione outro intervalo.")];
    const details = box("aiKpis",stat("Tokens",amount(d.total.tokens)),stat("API estimada",cost(d.total)),stat("Concluídos",number(d.count),"Pedidos principais concluídos pelo Codex"));
    const byCost = metric === "usd";
    const header = box("aiHeading",note("Selecione um projeto para ver os modelos"),switcher([["tokens","Tokens"],["usd","US$"]],metric,v=>{metric=v;}));
    const ranked = d.projects.sort((a,b)=>b[metric]-a[metric]);
    const list = box("aiRankList");
    ranked.forEach((row,i) => {
      const part = d.total[metric] ? row[metric]/d.total[metric] : 0;
      const pct = byCost && !row.priced ? "—" : (part*100).toLocaleString("pt-BR",{maximumFractionDigits:1}) + "%";
      const value = byCost ? cost(row) : compact(row.tokens);
      const alt = byCost ? compact(row.tokens) + " tokens" : cost(row);
      const item = button("",()=>{filter=row.name; deliveryMode=true; go(3);},"aiRank");
      const label = text(row.name,"aiRankName");
      const info = box("aiRankInfo",box("aiHeading",label,text(value,"aiRankValue")),
        bar(row[metric],d.total[metric],colors[Math.min(i,3)]),
        box("aiHeading",note(requests(row.done) + " · " + alt),note(pct)));
      item.append(text(String(i+1).padStart(2,"0"),"aiPlace"),info,text("›","aiArrow"));
      item.title = row.name + " · " + number(row.tokens) + " tokens · " + cost(row);
      item.setAttribute("aria-label",item.title);
      list.append(item);
    });
    return [top,details,...partialNotes(d),header,list,pricingNote(),note("Entrada e saída sem leituras de cache. As pastas do mesmo repositório são agrupadas quando o registro permite.")];
  }

  function modelView(data) {
    const d = codexInsights(data,Date.now(),period,day,filter);
    const scope = filter ? button(filter + "  ×",()=>{filter="";refresh();},"aiFilter") : text("Todo o Codex","aiSectionTitle");
    if (filter) scope.title = "Remover filtro de " + filter;
    const controls = box("aiHeading",scope,periodSelector());
    const mode = switcher([[true,"Custo por entrega"],[false,"Uso por modelo"]],deliveryMode, v=>{deliveryMode=v;});
    mode.classList.add("aiMode");
    const nodes = [controls,mode,...partialNotes(d)];
    if (deliveryMode) {
      const max = Math.max(...d.delivered.map(r=>r.perRequest || 0),0);
      nodes.push(note("Uma entrega equivale a um pedido concluído. O custo inclui os agentes auxiliares."));
      if (!d.delivered.length) nodes.push(note("Nenhum pedido concluído neste período. Consulte Uso por modelo para ver o consumo em andamento."));
      for (const [i,r] of d.delivered.entries()) {
        const head = box("aiHeading",text(modelName(r.name),"aiRankName"),text(price(r) + " / pedido","aiRankValue"));
        head.title = r.name + " · " + cost(r) + " em " + requests(r.count);
        nodes.push(box("aiCard aiModelRow",head,bar(r.perRequest || 0,max,colors[i%4]),
          box("aiKpis",stat("Concluídos",number(r.count)),stat("Tokens / pedido",amount(r.perTokens)),stat("Tempo mediano",elapsed(r.median)))));
      }
      if (d.delivered.some(r=>r.count<5)) nodes.push(note("Com menos de 5 pedidos, a média pode variar bastante."));
      nodes.push(note("O custo médio varia com a complexidade dos pedidos. A conclusão não mede a qualidade do resultado."));
    } else {
      const total = d.models.reduce((n,r)=>n+r.tokens,0);
      if (!d.models.length) nodes.push(note("Sem registros do Codex neste período."));
      for (const [i,r] of d.models.entries()) {
        const head = box("aiHeading",text(modelName(r.name),"aiRankName"),text(cost(r),"aiRankValue"));
        head.title = r.name;
        nodes.push(box("aiCard aiModelRow",head,bar(r.tokens,total,colors[i%4]),
          box("aiHeading",note(compact(r.tokens) + " tokens"),note((total ? r.tokens/total*100 : 0).toLocaleString("pt-BR",{maximumFractionDigits:1}) + "% do uso")),
          box("aiKpis",stat("Entrada",amount(r.input)),stat("Saída",amount(r.output)),stat("Cache lido",amount(r.cached)))));
      }
      nodes.push(note("Consumo do modelo que executou cada etapa, inclusive revisões automáticas e pedidos interrompidos. O cache lido entra no preço e fica fora do total de tokens."));
    }
    return [...nodes,pricingNote()];
  }
  return { projectView, modelView, fromDay(when) { day = when; period = 7; filter = ""; go(2); },
    reset() { filter = ""; day = null; } };
}
