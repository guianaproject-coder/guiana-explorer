// Genera el mapa del Explorador (España en puntos + perímetros de destinos) y lo
// escribe en src/template.html entre <!--mapa-es--> y <!--/mapa-es-->.
// Uso (desde la raíz del repo, en una carpeta temporal con las dependencias):
//   npm i --no-save d3-geo topojson-client topojson-simplify es-atlas
//   curl -LO https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson
//   NODE_PATH=./node_modules node tools/mapa-explorador/generar.js ne_50m_admin_0_countries.geojson
// Fuentes: límites municipales del IGN (paquete es-atlas) y Natural Earth (países vecinos).
// Perímetros: Ride Bierzo = comarca de El Bierzo. Campos Cycling = APROXIMADO (Tierra de
// Campos no tiene delimitación oficial): ajustar MUNI_CAMPOS con el perímetro del estudio/SOMACYL.
const fs=require("fs"),path=require("path");
const topo=require("topojson-client"),ts=require("topojson-simplify"),d3=require("d3-geo");
const t=JSON.parse(fs.readFileSync(require.resolve("es-atlas/es/municipalities.json")));
const ne=JSON.parse(fs.readFileSync(process.argv[2]));
const M=require("./municipios.json");
const W=390,H=300,L="#C6F432";
const mun=t.objects.municipalities.geometries;
const nm=s=>s.normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase();
const pick=(lista)=>{const out=[];for(const [prov,ns] of Object.entries(lista)){const set=new Set(ns.map(nm));
  const g=mun.filter(g=>String(g.id).slice(0,2)===prov&&set.has(nm(g.properties.name)));
  const falta=ns.filter(n=>!g.find(x=>nm(x.properties.name)===nm(n)));if(falta.length)console.error("No encontrados ("+prov+"):",falta.join(", "));out.push(...g)}return out};
const outer=g=>({type:"MultiPolygon",coordinates:g.coordinates.filter(p=>d3.geoArea({type:"Polygon",coordinates:[p[0]]})>2e-6).map(p=>[p[0]])});
const bz=outer(topo.merge(t,pick(M.bierzo))),cp=outer(topo.merge(t,pick(M.campos)));
// versión simplificada para la vista de España
const ps=ts.presimplify(t),tsim=ts.simplify(ps,ts.quantile(ps,0.12));
const can=g=>String(g.id)==="05";
const regs=topo.feature(tsim,tsim.objects.autonomous_regions);
const pen={type:"FeatureCollection",features:regs.features.filter(f=>!can(f))};
const spainS=topo.merge(tsim,tsim.objects.autonomous_regions.geometries.filter(g=>!can(g)));
const nb=ne.features.filter(f=>["PRT","FRA","AND","MAR","DZA","GIB"].includes(f.properties.ADM0_A3));
const r=s=>(s||"").replace(/(\d+\.\d)\d+/g,"$1");
const f=x=>x.toFixed(1);
const proj=()=>d3.geoConicConformal().rotate([3.6,0]).parallels([37,43]);
// --- España
const pe=proj().fitExtent([[14,8],[W-14,H-8]],pen),p=d3.geoPath(pe),pc=d3.geoPath(proj().fitExtent([[14,8],[W-14,H-8]],pen).clipExtent([[-4,-4],[W+4,H+4]]));
const inner=topo.mesh(tsim,tsim.objects.autonomous_regions,(a,b)=>a!==b&&!can(a)&&!can(b));
const cyl=regs.features.find(f=>String(f.id)==="07");
const cpr=d3.geoPath(d3.geoConicConformal().rotate([15.5,0]).parallels([27,29]).fitExtent([[16,H-62],[112,H-12]],regs.features.find(can)));
const [bx,by]=p.centroid(bz),[cx,cy]=p.centroid(cp);
const ES=`<g class="xg-es" style="transform-origin:${f(bx)}px ${f(by)}px">
<path d="${r(nb.map(x=>pc(x)).join(""))}" fill="#0F2B40"/>
<path d="${r(p(spainS))}" fill="#0E2A3F"/><path d="${r(p(spainS))}" fill="url(#xdot)"/><path d="${r(p(cyl))}" fill="url(#xdot2)"/>
<path d="${r(p(inner))}" fill="none" stroke="#2E5674" stroke-width=".8" stroke-dasharray="1.5 2.5"/>
<path d="${r(p(spainS))}" fill="none" stroke="#7FA3BF" stroke-width="1.3" stroke-linejoin="round"/>
<rect x="10" y="236" width="108" height="56" rx="8" fill="none" stroke="#2E5674"/><path d="${r(cpr(regs.features.find(can)))}" fill="url(#xdot)" stroke="#7FA3BF"/>
<g class="xlbl" font-size="8" letter-spacing="2" fill="#4E7391"><text x="12" y="190">PORTUGAL</text><text x="300" y="20">FRANCIA</text><text x="220" y="296">MARRUECOS</text><text x="234" y="175" fill="#6F93B0" font-size="9" letter-spacing="3">ESPAÑA</text></g>
<path class="xper" data-xgo="campos" d="${r(p(cp))}" fill="#F3E3B8" fill-opacity=".14" stroke="#F3E3B8" stroke-width="1.4" stroke-dasharray="3 2.5" stroke-linejoin="round"/>
<circle cx="${f(cx)}" cy="${f(cy)}" r="5.5" fill="#EEF3F6" stroke="#0B2233" stroke-width="2"/>
<path class="xper" data-xgo="bz" d="${r(p(bz))}" fill="${L}" fill-opacity=".22" stroke="${L}" stroke-width="1.6" stroke-linejoin="round"/>
<circle class="xpulse" cx="${f(bx)}" cy="${f(by)}" r="13" fill="#E9922C"/>
<circle cx="${f(bx)}" cy="${f(by)}" r="5.5" fill="#E9922C" stroke="#0B2233" stroke-width="2"/>
<circle cx="300" cy="74" r="5.5" fill="none" stroke="#9FB6C8" stroke-width="1.6" stroke-dasharray="2.5 2.5"/>
</g>`;
// --- Zoom a Ride Bierzo
const pz=proj().fitExtent([[40,30],[W-40,H-30]],{type:"Feature",geometry:bz}).clipExtent([[-4,-4],[W+4,H+4]]),q=d3.geoPath(pz);
const spainF=topo.merge(t,t.objects.autonomous_regions.geometries.filter(g=>!can(g)));
const P=ll=>pz(ll).map(f);
const [gcx,gcy]=P([-6.595,42.766]),[lcx,lcy]=P([-6.656,42.693]),[gpx,gpy]=P([-6.637,42.637]),[pnx,pny]=P([-6.598,42.546]);
const ZB=`<g class="xg-bz">
<path d="${r(nb.map(x=>q(x)).join(""))}" fill="#0F2B40"/>
<path d="${r(q(spainF))}" fill="#0E2A3F"/><path d="${r(q(spainF))}" fill="url(#xdot)"/>
<path d="${r(q(topo.mesh(t,t.objects.provinces)))}" fill="none" stroke="#2E5674" stroke-dasharray="1.5 3"/>
<path d="${r(q(bz))}" fill="${L}" fill-opacity=".14" stroke="${L}" stroke-width="2.2" stroke-linejoin="round"/>
<circle cx="${pnx}" cy="${pny}" r="3" fill="#9FB6C8"/><text class="xlbl" x="${f(+pnx+7)}" y="${f(+pny+4)}" font-size="10" font-weight="400" fill="#9FB6C8">Ponferrada</text>
<circle cx="${gcx}" cy="${gcy}" r="22" fill="#E9922C" opacity=".25"/><circle cx="${gcx}" cy="${gcy}" r="11" fill="#E9922C" stroke="#0B2233" stroke-width="2.5"/>
<path d="M${lcx} ${lcy}L${gpx} ${gpy}" fill="none" stroke="#9FB6C8" stroke-width="1.5" stroke-dasharray="2 4" stroke-linecap="round"/>
<circle cx="${lcx}" cy="${lcy}" r="8" fill="#EEF3F6" stroke="#0B2233" stroke-width="2.5"/><circle cx="${gpx}" cy="${gpy}" r="8" fill="#EEF3F6" stroke="#0B2233" stroke-width="2.5"/>
<text class="xlbl" x="24" y="282" font-size="9" letter-spacing="2" fill="${L}">PERÍMETRO · COMARCA DEL BIERZO</text>
</g>`;
const pct=(x,y)=>`left:${(x/W*100).toFixed(1)}%;top:${(y/H*100).toFixed(1)}%`;
const svg=`<svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><defs><pattern id="xdot" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.05" fill="#5C82A0" opacity=".55"/></pattern><pattern id="xdot2" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.15" fill="#8DB0CB" opacity=".7"/></pattern></defs><rect width="${W}" height="${H}" fill="#0A1E2E"/>
${ES}
${ZB}
</svg>
    <button class="mtag hot xt-es" type="button" data-xgo="bz" style="${pct(6,64)}"><b>Ride Bierzo ›</b>Activo · puntos x2</button>
    <a class="mtag xt-es" href="#campos" style="${pct(140,90)}"><b>Campos Cycling</b>2027 ›</a>
    <button class="mtag xt-es" type="button" style="${pct(272,104)};border-style:dashed" data-toast="¿Gestionas un destino de calidad? Escríbenos"><b>Tu destino</b>Súmate</button>
    <button class="mreg xt-es" type="button" data-toast="Rumanía: destinos en preparación">España · Rumanía</button>
    <button class="mtag xt-bz" type="button" data-xgo="es" style="left:12px;top:12px">‹ España</button>
    <a class="mtag hot xt-bz" href="#gran-corta" style="${pct(+gcx-168,+gcy-34)}"><b>Gran Corta ›</b>Fabero · bike park</a>
    <a class="mtag xt-bz" href="#puerta-de-ancares" style="${pct(+gpx+18,+gpy-26)}"><b>Puerta de Ancares ›</b>Galaxy Park · La Colmena</a>
    <a class="mreg xt-bz" href="#territorio">Ver Ride Bierzo ›</a>
`;
const tf=path.join(__dirname,"../../src/template.html");let s=fs.readFileSync(tf,"utf8");
const a=s.indexOf("<!--mapa-es-->"),b=s.indexOf("<!--/mapa-es-->");if(a<0||b<0)throw Error("faltan los marcadores <!--mapa-es-->");
s=s.slice(0,a+14)+"\n"+svg+"    "+s.slice(b);fs.writeFileSync(tf,s);console.error("Mapa escrito:",svg.length,"bytes");
