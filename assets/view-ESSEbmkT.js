import{At as e,C as t,Ct as n,Dt as r,F as i,I as a,Mt as o,Ot as s,St as c,T as l,U as u,W as d,b as f,d as p,g as m,h,ht as g,jt as _,kt as v,l as y,mt as b,nt as x,p as S,rt as C,t as w,tt as T,u as E,ut as ee,wt as D}from"./index-DiQveX0w.js";import{a as O,c as k,o as A,r as j,s as M}from"./harbor3d-DepaJ1_T.js";import{a as N,i as P,t as te}from"./env-DP6k4c6K.js";var F={asphalt:0,paint:1,paintYellow:2,sidewalk:3,curb:4,facade:5,roof:6,sign:7,metal:8,glow:9,foliage:10,tactile:12,grass:13},ne=`
  attribute vec3 color;
  attribute vec4 info;
  varying vec3 vWorld; varying vec3 vNormal; varying vec3 vColor; varying vec2 vUv; varying vec4 vInfo;
  uniform float uMirror;
  void main() {
    vec4 p = modelMatrix * vec4(position, 1.0);
    vWorld = p.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vColor = color; vUv = uv; vInfo = info;
    gl_Position = projectionMatrix * viewMatrix * p;
  }`,re=`
  uniform sampler2D uLight, uAtlas, uReflection;
  uniform vec4 uLightBox;
  uniform vec2 uResolution, uCar, uDir;
  uniform float uBrake, uMirror, uTime;
  varying vec3 vWorld; varying vec3 vNormal; varying vec3 vColor; varying vec2 vUv; varying vec4 vInfo;

  vec3 fogged(vec3 c, vec3 world) {
    float d = distance(world.xz, cameraPosition.xz);
    return mix(c, vec3(0.085, 0.08, 0.125), smoothstep(60.0, 230.0, d) * 0.95);
  }
  float hash21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float hash31(vec3 q) { q = fract(q * 0.1031); q += dot(q, q.zyx + 31.32); return fract((q.x + q.y) * q.z); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float box(vec2 p, vec2 lo, vec2 hi, vec2 aa) { vec2 s = smoothstep(lo - aa, lo + aa, p) * (1.0 - smoothstep(hi - aa, hi + aa, p)); return s.x * s.y; }

  vec3 windowTone(float h) {
    if (h < 0.55) return vec3(1.0, 0.62, 0.28);      // incandescente
    if (h < 0.78) return vec3(1.0, 0.86, 0.6);       // blanco cálido
    if (h < 0.9) return vec3(0.65, 0.95, 0.8);       // fluorescente verdoso
    return vec3(0.55, 0.7, 1.0);                     // pantalla azul
  }
  vec3 lightAt(vec2 gameXY) {
    vec2 uv = (gameXY - uLightBox.xy) / uLightBox.zw;
    vec3 t = texture2D(uLight, uv).rgb;
    return t * t * 3.0;
  }

  void main() {
    float kind = floor(vInfo.x + 0.5);
    vec3 N = normalize(vNormal);
    float height = uMirror > 0.5 ? -vWorld.y : vWorld.y;
    if (uMirror > 0.5) { if (vWorld.y > -0.02) discard; N.y = -N.y; }
    else if (kind == 5.0 && vWorld.y > 1.6) {
      // Lo que se interpone entre la cámara y el coche se vuelve translúcido (tramado).
      vec2 ground = cameraPosition.xz + (vWorld.xz - cameraPosition.xz) * cameraPosition.y / max(cameraPosition.y - vWorld.y, 1.0);
      float keep = 0.3 + 0.7 * smoothstep(2.5, 6.0, distance(ground, uCar));
      float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (dither > keep && distance(cameraPosition.xz, vWorld.xz) < 40.0) discard;
    }
    vec2 gp = vWorld.xz;
    vec2 game = vec2(vWorld.x, -vWorld.z);
    vec3 albedo = vColor;
    vec3 emissive = vec3(0.0);
    float wet = 0.0, pool = 0.0, gloss = 0.0;
    float gain = 5.5;           // exposición del suelo: las farolas son la única luz fuerte
    float up = 1.0;             // peso de la luz de la calle según altura

    if (kind < 0.5) {            // asfalto
      float n1 = vnoise(gp * 1.3), n2 = vnoise(gp * 6.5), n3 = vnoise(gp * 0.11 + 4.0);
      albedo *= 0.8 + 0.4 * n1 * (0.6 + 0.8 * n2);
      pool = smoothstep(0.52, 0.72, n3);
      wet = 0.55 + 0.45 * pool;
      albedo *= 1.0 - 0.28 * pool;
      gloss = 1.0;
    } else if (kind < 2.5) {     // pintura
      float worn = smoothstep(0.18, 0.55, vnoise(gp * 4.2) * 0.7 + vnoise(gp * 17.0) * 0.4);
      albedo = mix(vec3(0.05), albedo, 0.35 + 0.65 * worn);
      wet = 0.5; gloss = 0.7;
    } else if (kind < 3.5) {     // acera
      vec2 g = abs(fract(gp / 0.75 + 0.5) - 0.5);
      float seam = smoothstep(0.012, 0.035, min(g.x, g.y));
      albedo *= (0.78 + 0.22 * seam) * (0.85 + 0.3 * vnoise(gp * 3.0));
      wet = 0.32; gloss = 0.5;
    } else if (kind < 4.5) {     // bordillo
      albedo *= 0.85 + 0.3 * vnoise(gp * 5.0 + height);
      wet = 0.1;
    } else if (kind < 5.5) {     // fachada
      float seed = vInfo.y;
      float zi = floor(vInfo.z + 0.5);
      float shop = mod(zi, 2.0), type = floor(zi / 2.0);
      float hAbove = vInfo.w;     // altura total del edificio
      vec2 q = vUv;               // metros: x a lo largo de la pared, y en vertical
      vec2 aa = fwidth(q) * 0.7 + 1e-4;
      float stain = vnoise(vec2(q.x * 3.0, q.y * 0.16) + seed * 40.0);
      albedo *= (0.82 + 0.3 * vnoise(q * 1.4 + seed * 9.0)) * (1.0 - 0.22 * smoothstep(0.55, 0.9, stain) * smoothstep(1.0, 0.0, q.y / max(hAbove, 1.0)));
      float floorH = type > 1.5 ? 3.9 : 3.3;
      float fy = fract(q.y / floorH), fl = floor(q.y / floorH);
      float modW = type > 1.5 ? 1.8 : (type > 0.5 ? 2.6 : 3.1);
      float fx = fract(q.x / modW), cx = floor(q.x / modW);
      float lit = 0.0, win = 0.0, glow = 0.0;
      vec3 glass = vec3(0.012, 0.02, 0.034) + vec3(0.02, 0.03, 0.05) * smoothstep(0.0, 1.0, fy);
      vec3 inside = vec3(0.0);
      float litChance = 0.18 + 0.4 * fract(seed * 7.13);
      if (shop > 0.5 && q.y < 4.2) {            // escaparate: cristal continuo con luz interior
        float modS = 4.4; float sx = fract(q.x / modS), sc = floor(q.x / modS);
        win = box(vec2(sx, q.y / 4.2), vec2(0.04, 0.07), vec2(0.96, 0.86), aa / vec2(modS, 4.2));
        float on = step(hash31(vec3(sc, seed * 31.0, 3.0)), 0.8);
        vec3 tone = mix(vec3(1.0, 0.72, 0.4), vec3(0.8, 0.92, 1.0), step(0.6, hash31(vec3(sc, seed * 17.0, 9.0))));
        float wy = q.y / 4.2;
        float shelves = 0.45 + 0.55 * step(0.45, fract(wy * 4.0 + hash21(vec2(sc, seed)) * 0.5));
        float lights = smoothstep(0.76, 0.84, wy) * 1.1;
        inside = tone * (0.2 + 0.4 * shelves * smoothstep(0.0, 0.5, wy) + lights) * on * 0.75;
        float mull = smoothstep(0.0, 0.02, abs(sx - 0.5) - 0.012);
        win *= mull;
        glass = glass * 2.0;
        lit = on;
      } else if (shop > 0.5 && q.y < 6.2) {     // franja de rótulo sobre el escaparate
        albedo *= 0.6;
      } else if (type > 1.5) {                    // muro cortina
        win = box(vec2(fx, fy), vec2(0.04, 0.06), vec2(0.96, 0.94), aa / vec2(modW, floorH));
        win *= 1.0 - 0.5 * step(0.92, fy) ;
        float on = step(hash31(vec3(cx, fl, seed * 53.0)), litChance * 0.75);
        float shade = 0.5 + 0.5 * vnoise(vec2(cx * 0.7, fl * 0.9) + seed * 20.0);
        inside = windowTone(hash31(vec3(cx, fl, 5.0))) * on * (0.3 + shade * 0.6) * 0.85;
        glass = glass + vec3(0.02, 0.035, 0.07) * (0.4 + 0.6 * smoothstep(0.0, 1.0, q.y / max(hAbove, 1.0)));
        float bl = step(0.55, hash31(vec3(cx, fl, 21.0)));
        inside *= (0.2 + 0.8 * smoothstep(0.05, 0.95, fy)) * mix(1.0, 0.3 + 0.7 * step(0.5, fract(fx * 5.0)), bl);
        lit = on;
      } else if (type > 0.5) {                   // oficinas: ventana corrida
        win = box(vec2(fx, fy), vec2(0.0, 0.3), vec2(1.0, 0.78), aa / vec2(modW, floorH));
        float on = step(hash31(vec3(floor(q.x / (modW * 3.0)), fl, seed * 61.0)), litChance * 1.2);
        inside = mix(vec3(0.75, 0.95, 0.85), vec3(1.0, 0.8, 0.5), step(0.5, hash31(vec3(cx, fl, 8.0)))) * on * 0.7 * (0.5 + 0.8 * vnoise(vec2(cx, fl)));
        win *= smoothstep(0.0, 0.03, abs(fx - 0.5) - 0.0) + 0.0;
        lit = on;
        albedo *= 0.8 + 0.2 * smoothstep(0.3, 0.1, abs(fy - 0.54));
      } else {                                   // apartamentos: ventana + balcón
        win = box(vec2(fx, fy), vec2(0.17, 0.3), vec2(0.83, 0.84), aa / vec2(modW, floorH));
        float on = step(hash31(vec3(cx, fl, seed * 47.0)), litChance);
        float tv = step(0.88, hash31(vec3(cx, fl, 11.0)));
        float blind = 0.35 + 0.65 * smoothstep(0.45, 0.9, fy) ;
        inside = (windowTone(hash31(vec3(cx, fl, 2.0))) * 0.8 * blind * (0.4 + 0.8 * hash31(vec3(cx, fl, 7.0)))
                 + tv * vec3(0.2, 0.45, 1.0) * (0.6 + 0.4 * sin(uTime * 9.0 + cx * 3.0))) * on;
        float slab = box(vec2(fx, fy), vec2(0.0, 0.0), vec2(1.0, 0.12), aa / vec2(modW, floorH));
        float rail = box(vec2(fx, fy), vec2(0.1, 0.12), vec2(0.9, 0.3), aa / vec2(modW, floorH)) * 0.45 * step(0.5, hash31(vec3(cx, fl, 4.0)));
        float ac = box(vec2(fx, fy), vec2(0.72, 0.14), vec2(0.9, 0.27), aa / vec2(modW, floorH)) * step(0.62, hash31(vec3(cx, fl, 13.0)));
        albedo *= 1.0 - 0.45 * slab - 0.35 * rail - 0.6 * ac;
        lit = on;
      }
      vec3 frame = albedo * 0.45;
      vec3 winColor = glass + inside;
      albedo = mix(albedo, frame, win * 0.5);
      emissive = winColor * win;
      albedo = mix(albedo, vec3(0.01), win * (1.0 - lit) * 0.6);
      gain = 2.3;
      up = exp(-max(q.y, 0.0) / 6.0);
      wet = 0.0;
    } else if (kind < 6.5) {     // azotea
      albedo *= 0.8 + 0.4 * vnoise(gp * 0.8);
      up = 0.35;
    } else if (kind < 7.5) {     // rótulo de neón
      vec4 a = texture2D(uAtlas, vUv);
      emissive = a.rgb * (1.5 + vInfo.z) * (0.92 + 0.08 * sin(uTime * 7.0 + vInfo.y * 80.0));
      albedo = vec3(0.02) + a.rgb * 0.05;
      if (a.a < 0.04 && vInfo.w < 0.5) { albedo = vec3(0.015); emissive = vec3(0.0); }
      gain = 0.0;
    } else if (kind < 8.5) {     // metal / mobiliario
      albedo *= 0.8 + 0.3 * vnoise(gp * 9.0 + height);
      wet = 0.2; gloss = 0.4; gain = 1.3;
    } else if (kind < 9.5) {     // emisor liso (farolas, semáforos, máquinas)
      emissive = vColor * vInfo.z; albedo = vColor * 0.1; gain = 0.0;
    } else if (kind < 10.5) {    // follaje
      float n = vnoise(gp * 2.2 + height * 1.7);
      albedo *= 0.6 + 0.7 * n;
    } else if (kind < 12.5) {    // baldosa podotáctil
      vec2 g = fract(gp / 0.3) - 0.5;
      float dots = smoothstep(0.3, 0.18, length(g));
      albedo = mix(albedo * 0.7, albedo * 1.15, dots);
      wet = 0.25; gloss = 0.4;
    } else {                     // césped
      albedo *= 0.6 + 0.8 * vnoise(gp * 5.0);
    }

    vec3 L = lightAt(game + N.xz * 1.2 * (1.0 - abs(N.y)) * vec2(1.0, -1.0));
    vec3 ambient = vec3(0.016, 0.024, 0.05);
    vec3 c = albedo * (ambient * gain * 0.7 + L * gain * up);

    // Faros y pilotos del coche iluminan lo que tienen delante y detrás.
    vec2 rel = vWorld.xz - uCar;
    if (dot(rel, rel) < 340.0 && gain > 0.0) {
      float forward = dot(rel, uDir);
      float side = abs(rel.x * uDir.y - rel.y * uDir.x);
      float head = smoothstep(1.8, 3.5, forward) * smoothstep(17.0, 5.0, forward) * smoothstep(1.6 + forward * 0.3, 0.3, side) * smoothstep(4.0, 0.6, height);
      c += head * (albedo * vec3(1.3, 1.5, 1.9) * 3.0 + vec3(0.02, 0.026, 0.036));
      float tail = smoothstep(4.5, 1.0, length(rel + uDir * 2.6)) * smoothstep(2.5, 0.3, height);
      c += tail * (0.45 + 0.9 * uBrake) * (albedo * vec3(1.2, 0.1, 0.12) * 3.0 + vec3(0.06, 0.0, 0.007));
    }

    // Reflejo especular del suelo mojado (pasada con el mundo del revés).
    if (wet > 0.0 && N.y > 0.5 && uMirror < 0.5) {
      vec2 uv = gl_FragCoord.xy / uResolution;
      vec2 ripple = vec2(vnoise(gp * 2.3) - 0.5, vnoise(gp * 2.3 + 17.0) - 0.5) * mix(0.012, 0.003, pool);
      float blur = mix(0.016, 0.004, pool);
      vec3 r = texture2D(uReflection, uv + ripple).rgb * 0.36;
      r += texture2D(uReflection, uv + ripple + vec2(0.0, blur)).rgb * 0.22;
      r += texture2D(uReflection, uv + ripple - vec2(0.0, blur)).rgb * 0.22;
      r += texture2D(uReflection, uv + ripple + vec2(0.0, blur * 2.4)).rgb * 0.1;
      r += texture2D(uReflection, uv + ripple - vec2(0.0, blur * 2.4)).rgb * 0.1;
      vec3 V = normalize(cameraPosition - vWorld);
      float fres = 0.04 + 0.96 * pow(1.0 - clamp(V.y, 0.0, 1.0), 5.0);
      float strength = clamp((0.06 + 0.3 * wet + 0.5 * pool) * gloss + fres * wet * 0.6, 0.0, 0.9);
      c = c * (1.0 - 0.2 * pool * gloss) + r * strength;
    }
    gl_FragColor = vec4(fogged(c + emissive, vWorld), 1.0);
  }`;function ie(e,t){return new b({uniforms:{...e,...t},vertexShader:ne,fragmentShader:re})}var I=()=>new h(new Uint8Array([0,0,0,255]),1,1),L=2048,R=1024,z=[`ラーメン 一番`,`居酒屋 やまと`,`CAFÉ 喫茶`,`SLIDE DISTRICT`,`薬局 24H`,`カラオケ BOX`,`ゲームセンター`,`ホテル 月光`],B=[`ラーメン`,`居酒屋`,`焼肉`,`寿司`,`酒`,`BAR`,`麻雀`,`パチンコ`,`喫茶`,`夜`,`ホテル`,`KARAOKE`,`カラオケ`,`薬`,`歯科`,`24H`],V=[`#ff3b6b`,`#2fe6ff`,`#ffd23f`,`#7dff8a`,`#ff8a3b`,`#f5f1ff`,`#c77dff`,`#ff5fd2`],H=`"Noto Sans JP","Noto Sans CJK JP","Hiragino Sans","Yu Gothic","Meiryo",sans-serif`;function U(e,t){if(!e){let e=t%2,n=Math.floor(t/2),r=e*1024,i=n*128;return[(r+4)/L,1-(i+124)/R,(r+1020)/L,1-(i+4)/R]}let n=t*128;return[(n+4)/L,1-1020/R,(n+124)/L,1-516/R]}function W(e,t,n){e.save(),e.fillStyle=t,e.shadowColor=t,e.shadowBlur=18,n(),e.shadowBlur=8,n(),e.shadowBlur=0,e.fillStyle=`#ffffff`,e.globalAlpha=.55,n(),e.restore()}function G(){let e=document.createElement(`canvas`);e.width=L,e.height=R;let t=e.getContext(`2d`);t.textAlign=`center`,t.textBaseline=`middle`,z.forEach((e,n)=>{let r=n%2,i=Math.floor(n/2),a=r*1024,o=i*128,s=V[n*3%V.length];t.fillStyle=`rgba(8,6,16,0.92)`,t.fillRect(a+4,o+4,1016,120),t.strokeStyle=s,t.lineWidth=4,t.strokeRect(a+10,o+10,1004,108),t.font=`900 78px ${H}`,W(t,s,()=>t.fillText(e,a+512,o+68,940))}),B.forEach((e,n)=>{let r=n*128,i=V[(n*5+2)%V.length];t.fillStyle=`rgba(8,6,16,0.92)`,t.fillRect(r+4,516,120,504),t.strokeStyle=i,t.lineWidth=4,t.strokeRect(r+10,522,108,492);let a=[...e],o=Math.min(84,470/a.length);t.font=`900 ${o}px ${H}`,a.forEach((e,n)=>W(t,i,()=>t.fillText(e,r+64,526+(n+.5)*(480/a.length),100)))});let n=new p(e);return n.colorSpace=``,n.minFilter=a,n.magFilter=i,n.anisotropy=4,n.generateMipmaps=!0,n}var K=class{p=[];n=[];c=[];uv=[];info=[];i=[];quad(e,t,n,r,i,a,o,s){let c=this.p.length/3;for(let[c,l,u]of[[e,o[0],o[1]],[t,o[2],o[1]],[n,o[2],o[3]],[r,o[0],o[3]]])this.p.push(c[0],c[2],-c[1]),this.n.push(i[0],i[2],-i[1]),this.c.push(a[0],a[1],a[2]),this.uv.push(l,u),this.info.push(s[0],s[1],s[2],s[3]);let l=[t[0]-e[0],t[2]-e[2],-(t[1]-e[1])],u=[n[0]-e[0],n[2]-e[2],-(n[1]-e[1])],d=[l[1]*u[2]-l[2]*u[1],l[2]*u[0]-l[0]*u[2],l[0]*u[1]-l[1]*u[0]];d[0]*i[0]+d[1]*i[2]+d[2]*-i[1]<0?this.i.push(c,c+2,c+1,c,c+3,c+2):this.i.push(c,c+1,c+2,c,c+2,c+3)}flat(e,t,n,r,i=1){this.quad([e.x0,e.y0,t],[e.x1,e.y0,t],[e.x1,e.y1,t],[e.x0,e.y1,t],[0,0,1],n,[e.x0*i,e.y0*i,e.x1*i,e.y1*i],r)}box(e,t,n,r,i,a,o,s,c=0){let l=Math.cos(c),u=Math.sin(c),d=(n,r,i)=>[e+n*l-r*u,t+n*u+r*l,i],f=n/2,p=r/2,m=[[-f,-p],[f,-p],[f,p],[-f,p]];for(let e=0;e<4;e++){let[t,n]=m[e],[r,c]=m[(e+1)%4],f=c-n,p=-(r-t),h=Math.hypot(f,p),g=[(f*l-p*u)/h,(f*u+p*l)/h,0];this.quad(d(t,n,i),d(r,c,i),d(r,c,a),d(t,n,a),g,o,[0,i,h,a],s)}this.quad(d(-f,-p,a),d(f,-p,a),d(f,p,a),d(-f,p,a),[0,0,1],o,[0,0,n,r],s)}geometry(){let e=new E;return e.setAttribute(`position`,new y(new Float32Array(this.p),3)),e.setAttribute(`normal`,new y(new Float32Array(this.n),3)),e.setAttribute(`color`,new y(new Float32Array(this.c),3)),e.setAttribute(`uv`,new y(new Float32Array(this.uv),2)),e.setAttribute(`info`,new y(new Float32Array(this.info),4)),e.setIndex(new y(this.p.length/3>65535?new Uint32Array(this.i):new Uint16Array(this.i),1)),e.computeBoundingSphere(),e}},q=110,J=3.4,Y=.16,X=(e,t=0,n=0,r=0)=>[e,t,n,r];function ae(e,t){let n=new Map,r=(e,t)=>{let r=`${Math.floor(e/q)}:${Math.floor(t/q)}`,i=n.get(r);return i||(i=new K,n.set(r,i)),i},i=v(e.seed^0x9e3779b9),a=[],o=[],s=(e,t,n)=>[e,t,n],c=s(.056,.058,.068),l=s(.78,.78,.74),u=s(.8,.6,.08);for(let t of e.roads){let e=t.width/2-J,n=t.axis===`y`?{x0:t.at-e,x1:t.at+e,y0:t.from,y1:t.to}:{x0:t.from,x1:t.to,y0:t.at-e,y1:t.at+e};for(let e=t.from;e<t.to;e+=q){let i=Math.min(t.to,e+q),a=t.axis===`y`?{...n,y0:e,y1:i}:{...n,x0:e,x1:i};r((a.x0+a.x1)/2,(a.y0+a.y1)/2).flat(a,0,c,X(F.asphalt),1)}}let f=(e,t,n,i,a,o,s,c=F.paint)=>{let l=e===`y`?{x0:t+n,x1:t+i,y0:a,y1:o}:{x0:a,x1:o,y0:t+n,y1:t+i};r((l.x0+l.x1)/2,(l.y0+l.y1)/2).flat(l,.012,s,X(c),1)};for(let t of e.roads){let n=t.width/2-J,r=e.roads.filter(e=>e.axis!==t.axis).map(e=>[e.at-(e.width/2-J),e.at+(e.width/2-J)]).sort((e,t)=>e[0]-t[0]),i=[],a=t.from;for(let e of r)e[0]>a&&i.push([a,e[0]]),a=e[1];a<t.to&&i.push([a,t.to]);for(let[e,r]of i)if(f(t.axis,t.at,-n+.25,-n+.4,e,r,l),f(t.axis,t.at,n-.4,n-.25,e,r,l),t.kind===`avenue`){f(t.axis,t.at,-.3,-.15,e,r,u,F.paintYellow),f(t.axis,t.at,.15,.3,e,r,u,F.paintYellow);for(let i of[-1,1])for(let a=e+2;a+3<r;a+=8)f(t.axis,t.at,n/2*i-.08,n/2*i+.08,a,a+3,l)}else for(let n=e+2;n+3<r;n+=8)f(t.axis,t.at,-.08,.08,n,n+3.5,l);for(let e of r)for(let r of[-1,1]){let i=r<0?e[0]:e[1],a=i+r*2.4;for(let e=-n+.8;e+.55<n-.5;e+=1.15)f(t.axis,t.at,e,e+.55,a-1.5,a+1.5,l);let o=i+r*5,s=-r,c=t.axis===`x`?s:-s,u=c>0?.35:-n+.45,d=c>0?n-.45:-.35;f(t.axis,t.at,u,d,o-.2,o+.2,l)}}for(let t of e.blocks){let e=r((t.x0+t.x1)/2,(t.y0+t.y1)/2);e.flat(t,Y,s(.19,.185,.18),X(F.sidewalk),1),e.quad([t.x0,t.y0,0],[t.x1,t.y0,0],[t.x1,t.y0,Y],[t.x0,t.y0,Y],[0,-1,0],s(.2,.2,.2),[0,0,t.x1-t.x0,Y],X(F.curb)),e.quad([t.x1,t.y0,0],[t.x1,t.y1,0],[t.x1,t.y1,Y],[t.x1,t.y0,Y],[1,0,0],s(.2,.2,.2),[0,0,t.y1-t.y0,Y],X(F.curb)),e.quad([t.x1,t.y1,0],[t.x0,t.y1,0],[t.x0,t.y1,Y],[t.x1,t.y1,Y],[0,1,0],s(.2,.2,.2),[0,0,t.x1-t.x0,Y],X(F.curb)),e.quad([t.x0,t.y1,0],[t.x0,t.y0,0],[t.x0,t.y0,Y],[t.x0,t.y1,Y],[-1,0,0],s(.2,.2,.2),[0,0,t.y1-t.y0,Y],X(F.curb));let n=s(.62,.5,.06),i=(t,r,i,a)=>e.flat({x0:t,y0:r,x1:i,y1:a},.164,n,X(F.tactile),1);i(t.x0+5,t.y0+.1,t.x1-5,t.y0+.7),i(t.x0+5,t.y1-.7,t.x1-5,t.y1-.1),i(t.x0+.1,t.y0+5,t.x0+.7,t.y1-5),i(t.x1-.7,t.y0+5,t.x1-.1,t.y1-5)}let p=[s(.3,.3,.31),s(.34,.3,.25),s(.26,.15,.12),s(.22,.27,.31),s(.38,.38,.35),s(.14,.14,.16),s(.28,.25,.22)],m=s(.12,.12,.13),h=s(.17,.18,.2),g=(e,t,n,r,i,a,o,s,c,l)=>{let u=[[[t.x1,t.y0,n],[t.x1,t.y1,n],[t.x1,t.y1,r],[t.x1,t.y0,r],[1,0,0],t.y1-t.y0,0],[[t.x1,t.y1,n],[t.x0,t.y1,n],[t.x0,t.y1,r],[t.x1,t.y1,r],[0,1,0],t.x1-t.x0,1],[[t.x0,t.y1,n],[t.x0,t.y0,n],[t.x0,t.y0,r],[t.x0,t.y1,r],[-1,0,0],t.y1-t.y0,2],[[t.x0,t.y0,n],[t.x1,t.y0,n],[t.x1,t.y0,r],[t.x0,t.y0,r],[0,-1,0],t.x1-t.x0,3]];for(let[t,d,f,p,m,h,g]of u){let u=a*17+g*5;e.quad(t,d,f,p,m,i,[u,n-.16,u+h,r-.16],X(F.facade,a,o*2+(g===c?s:0),l))}},_=(e,t,n)=>{let r=e.front%2==0?e.y1-e.y0:e.x1-e.x0;if(r<9)return;let i=(t,n,r)=>{switch(e.front){case 0:return[e.x1+r,e.y0+t,n];case 1:return[e.x0+(e.x1-e.x0)-t,e.y1+r,n];case 2:return[e.x0-r,e.y1-t,n];default:return[e.x0+t,e.y0-r,n]}},o=e.front===0?[1,0,0]:e.front===1?[0,1,0]:e.front===2?[-1,0,0]:[0,-1,0],s=[1,1,1],c=Math.floor(n*8)%8,l=Math.min(8.5,r*.7),u=(r-l)/2,d=U(!1,c);t.quad(i(u,4.5,.06),i(u+l,4.5,.06),i(u+l,5.9,.06),i(u,5.9,.06),o,s,[d[0],d[1],d[2],d[3]],X(F.sign,n,.5,1));let f=U(!0,Math.floor(n*16*1.7)%16),p=Math.min(r-1.2,1.4+n*1e3%1*(r-3)),m=Math.min(e.height-.6,10.4),h=m-5.2;if(h>4){e.front%2;let r=(e,t,n)=>i(p+e,t,n),o=.15,c=1.25,l=e.front%2==0?[0,1,0]:[1,0,0],u=[-l[0],-l[1],0],d=(e,t)=>r(0,t,e),g=(e,t)=>d(e,t),_=(e,t)=>[e[0]+l[0]*t,e[1]+l[1]*t,e[2]];t.quad(_(g(o,h),.05),_(g(c,h),.05),_(g(c,m),.05),_(g(o,m),.05),l,s,f,X(F.sign,n,.8,1)),t.quad(_(g(c,h),-.05),_(g(o,h),-.05),_(g(o,m),-.05),_(g(c,m),-.05),u,s,[f[0],f[1],f[2],f[3]],X(F.sign,n,.8,1));let v=i(p,3,1);a.push({x:v[0],y:v[1],z:5,r:.9,g:.35+n*.5,b:.8-n*.4,radius:11})}let g=i(r/2,2.2,1.2);a.push({x:g[0],y:g[1],z:3,r:.5,g:.33,b:.18,radius:11})};for(let t of e.buildings){let e=(t.x0+t.x1)/2,n=(t.y0+t.y1)/2,a=r(e,n),o=p[Math.floor(t.seed*97)%p.length],c=t.kind===`tower`?t.seed>.35?2:1:t.kind===`mid`||t.kind===`shop`?+(t.seed>.5):0,l=+((t.kind===`shop`||t.kind===`mid`&&t.seed>.55)&&!t.edge),u=t.height,d=t.kind===`tower`&&t.seed>.4;d&&(u=t.height*.76),g(a,t,Y,u,o,t.seed,c,l,t.front,t.height),a.flat(t,u,m,X(F.roof),1);let f=u;if(d){let e=(t.x1-t.x0)*(.14+t.seed*.1),n=(t.y1-t.y0)*(.14+t.seed*.1),r={x0:t.x0+e,x1:t.x1-e,y0:t.y0+n,y1:t.y1-n};g(a,r,u,t.height,o,t.seed,c,0,9,t.height),a.flat(r,t.height,m,X(F.roof),1),f=t.height}let v=t.x1-t.x0,y=t.y1-t.y0,b=1+Math.floor(i()*3);for(let e=0;e<b;e++){let e=1+i()*2.4,n=1+i()*2.4;a.box(t.x0+2+i()*Math.max(.1,v-4),t.y0+2+i()*Math.max(.1,y-4),e,n,f,f+.8+i()*1.6,h,X(F.metal))}if(t.kind===`tower`||t.kind===`mid`&&t.seed>.7){let t=e+(i()-.5)*v*.3,r=n+(i()-.5)*y*.3,o=6+i()*9;a.box(t,r,.18,.18,f,f+o,h,X(F.metal)),a.box(t,r,.5,.5,f+o,f+o+.5,s(1,.08,.06),X(F.glow,0,3.2))}l&&_(t,a,t.seed)}let y=s(.17,.18,.2);for(let t of e.posts){let n=r(t.x,t.y);if(t.kind===`lamp`){if(n.box(t.x,t.y,.2,.2,Y,8.6,y,X(F.metal)),t.tx!==void 0&&t.ty!==void 0){let e=(t.x+t.tx)/2,r=(t.y+t.ty)/2,i=Math.atan2(t.ty-t.y,t.tx-t.x),a=Math.hypot(t.tx-t.x,t.ty-t.y);n.box(e,r,a,.12,8.5,8.65,y,X(F.metal),i),n.box(t.tx,t.ty,.9,.35,8.38,8.5,s(1,.82,.55),X(F.glow,0,3),i)}}else if(t.kind===`pole`)n.box(t.x,t.y,.28,.28,Y,10.5,s(.2,.17,.14),X(F.metal)),n.box(t.x,t.y,2.2,.1,9.4,9.55,y,X(F.metal)),n.box(t.x,t.y,1.5,.1,8.7,8.85,y,X(F.metal)),i()<.5&&n.box(t.x+.35,t.y,.5,.45,6.2,7.2,s(.3,.32,.3),X(F.metal));else if(t.kind===`signal`){n.box(t.x,t.y,.16,.16,Y,5.4,y,X(F.metal));let r=0;e.intersections.forEach((n,i)=>{Math.hypot(n.x-t.x,n.y-t.y)<Math.hypot(e.intersections[r].x-t.x,e.intersections[r].y-t.y)&&(r=i)});let i=e.intersections[r],a=t.x>=i.x?1:-1,c=t.y>=i.y?1:-1;for(let e of[`x`,`y`]){let i=e===`x`?a:0,l=e===`y`?c:0,u=t.x-i*1.9,d=t.y-l*1.9,f=e===`x`?5.15:4.4,p=e===`x`?0:Math.PI/2;n.box(t.x-i*.95,t.y-l*.95,1.9,.1,f+.35,f+.47,y,X(F.metal),p),n.box(u,d,e===`x`?.34:.95,e===`x`?.95:.34,f-.5,f+.45,s(.05,.05,.06),X(F.metal)),o.push({x:u+i*.18,y:d+l*.18,z:f,nx:i,ny:l,it:r,axis:e})}}else{let e=t.angle??0,r=[s(.9,.9,.95),s(.9,.12,.12),s(.1,.45,.9)];n.box(t.x,t.y,.8,1,Y,2.11,s(.75,.76,.8),X(F.metal),e),n.box(t.x+Math.cos(e)*.43,t.y+Math.sin(e)*.43,.04,.8,.36,1.8599999999999999,r[Math.floor(i()*3)],X(F.glow,0,1.8),e),a.push({x:t.x+Math.cos(e)*1.2,y:t.y+Math.sin(e)*1.2,z:1.2,r:.55,g:.65,b:.9,radius:6})}}let b=(e,t,n)=>{for(let r=0;r<n;r++){let n=t.x0+2.5+i()*(t.x1-t.x0-5),r=t.y0+2.5+i()*(t.y1-t.y0-5),a=3+i()*2.5,o=1.8+i()*1.4;e.box(n,r,.3,.3,Y,Y+a*.6,s(.16,.11,.08),X(F.metal));let c=s(.07+i()*.05,.17+i()*.1,.07),l=Array.from({length:6},(e,t)=>[n+Math.cos(t*Math.PI/3)*o,r+Math.sin(t*Math.PI/3)*o]),u=Y+a*.62,d=Y+a+o*.6,f=Y+a*.4;for(let t=0;t<6;t++){let i=l[t],a=l[(t+1)%6],o=(i[0]+a[0])/2-n,s=(i[1]+a[1])/2-r;e.quad([i[0],i[1],u],[a[0],a[1],u],[n,r,d],[n,r,d],[o,s,.8],c,[i[0],i[1],a[0],a[1]],X(F.foliage)),e.quad([a[0],a[1],u],[i[0],i[1],u],[n,r,f],[n,r,f],[o,s,-.8],c,[i[0],i[1],a[0],a[1]],X(F.foliage))}}};for(let t of e.features){let e=r((t.x0+t.x1)/2,(t.y0+t.y1)/2),n=(t.x0+t.x1)/2;if((t.y0+t.y1)/2,t.kind===`park`)e.flat(t,.18,s(.05,.11,.05),X(F.grass),1),b(e,t,9);else if(t.kind===`parking`){e.flat(t,.17,s(.045,.047,.055),X(F.asphalt),1);let n=[s(.7,.7,.72),s(.05,.05,.06),s(.55,.05,.06),s(.1,.2,.45),s(.65,.6,.5)];for(let r=t.x0+4;r+3<t.x1;r+=3.1)for(let a of[0,1]){let o=a===0?t.y0+3:t.y1-8.5;if(!(o+5.5>t.y1)&&(e.flat({x0:r,x1:r+.12,y0:o,y1:o+5.5},.18,s(.7,.7,.66),X(F.paint),1),i()<.55)){let t=n[Math.floor(i()*n.length)];e.box(r+1.55,o+2.8,1.7,4.2,.38,1.01,t,X(F.metal)),e.box(r+1.55,o+2.6,1.5,2.3,1.01,1.46,t,X(F.metal))}}}else{e.flat(t,.18,s(.16,.15,.14),X(F.sidewalk),1),b(e,{x0:t.x0,x1:t.x1,y0:t.y0,y1:t.y0+(t.y1-t.y0)*.35},4);let r=s(.55,.05,.04),i=n,o=t.y1-3;e.box(i-2.1,o,.5,.5,Y,4.5600000000000005,r,X(F.metal)),e.box(i+2.1,o,.5,.5,Y,4.5600000000000005,r,X(F.metal)),e.box(i,o,6.4,.5,4.16,4.66,s(.08,.08,.09),X(F.metal)),e.box(i,o,5.4,.4,3.46,3.81,r,X(F.metal)),e.flat({x0:i-1.2,x1:i+1.2,y0:t.y0+8,y1:o},.19,s(.25,.24,.22),X(F.sidewalk),1),e.box(n,t.y0+6,8,5.5,Y,3.56,s(.14,.1,.07),X(F.metal)),e.box(n,t.y0+6,10.5,7.5,3.56,4.26,s(.07,.07,.08),X(F.metal)),e.box(n,t.y0+6,7,5,4.26,5.0600000000000005,s(.07,.07,.08),X(F.metal));for(let t of[-2.4,2.4])e.box(i+t*1.4,o-6,.6,.6,Y,1.5599999999999998,s(.3,.3,.3),X(F.metal)),e.box(i+t*1.4,o-6,.7,.7,1.5599999999999998,2.16,s(1,.8,.5),X(F.glow,0,2.4)),a.push({x:i+t*1.4,y:o-6,z:1.8,r:1,g:.62,b:.3,radius:9})}}let x=[];for(let e of n.values()){let n=new d(e.geometry(),t);n.matrixAutoUpdate=!1,x.push(n)}return{meshes:x,sources:a,heads:o}}var oe=e=>{let t=parseInt(e.slice(1),16);return[(t>>16)/255,(t>>8&255)/255,(t&255)/255]},se=3;function ce(e,t){let[r,a,o,s]=e.bounds,c=Math.ceil(o-r),l=Math.ceil(s-a),u=new Uint8Array(c*l);for(let t of e.buildings)for(let e=Math.floor(t.y0-a);e<Math.ceil(t.y1-a);e++)for(let n=Math.floor(t.x0-r);n<Math.ceil(t.x1-r);n++)n>=0&&e>=0&&n<c&&e<l&&(u[e*c+n]=1);let d=new Float32Array(c*l*3),f=t.slice();for(let t of e.lamps){let[e,n,r]=oe(t.color);f.push({x:t.x,y:t.y,z:t.z,r:e*t.power,g:n*t.power,b:r*t.power,radius:30})}for(let e of f){let t=Math.ceil(e.radius),n=e.x-r,i=e.y-a;for(let r=Math.max(0,Math.floor(i-t));r<Math.min(l,Math.ceil(i+t));r++)for(let a=Math.max(0,Math.floor(n-t));a<Math.min(c,Math.ceil(n+t));a++){let t=a+.5,o=r+.5,s=t-n,f=o-i,p=s*s+f*f;if(p>e.radius*e.radius)continue;let m=Math.sqrt(p),h=Math.floor(m),g=!1;for(let e=1;e<h&&!g;e++){let t=Math.floor(n+s*e/m),r=Math.floor(i+f*e/m);t>=0&&r>=0&&t<c&&r<l&&u[r*c+t]&&(g=!0)}if(g)continue;let _=Math.max(e.z,.5),v=_*_/(_*_+p)**1.5*_,y=1-(m/e.radius)**3,b=v*Math.max(0,y),x=(r*c+a)*3;d[x]+=e.r*b,d[x+1]+=e.g*b,d[x+2]+=e.b*b}}let p=new Uint8Array(c*l*4);for(let e=0;e<c*l;e++){for(let t=0;t<3;t++)p[e*4+t]=Math.round(Math.sqrt(Math.min(1,d[e*3+t]/se))*255);p[e*4+3]=255}let m=new h(p,c,l,ee,n);return m.colorSpace=``,m.minFilter=m.magFilter=i,m.generateMipmaps=!1,m.needsUpdate=!0,{texture:m,box:[r,a,c,l]}}var Z=class{p=[];n=[];c=[];part=[];i=[];box(e,t,n,r,i,a,o,s,c=0){let l=n/2,u=r/2,d=c,f=[[e-l,t-u,i],[e+l,t-u,i],[e+l,t+u,i],[e-l,t+u,i],[e-l+d,t-u+d*.5,a],[e+l-d,t-u+d*.5,a],[e+l-d,t+u-d*.5,a],[e-l+d,t+u-d*.5,a]];for(let[e,t]of[[[0,1,5,4],[0,-1,0]],[[1,2,6,5],[1,0,0]],[[2,3,7,6],[0,1,0]],[[3,0,4,7],[-1,0,0]],[[4,5,6,7],[0,0,1]]]){let n=this.p.length/3;for(let n of e){let e=f[n];this.p.push(e[0],e[2],-e[1]),this.n.push(t[0],t[2],-t[1]),this.c.push(o[0],o[1],o[2]),this.part.push(s)}this.i.push(n,n+1,n+2,n,n+2,n+3)}}geometry(){let e=new E;return e.setAttribute(`position`,new y(new Float32Array(this.p),3)),e.setAttribute(`normal`,new y(new Float32Array(this.n),3)),e.setAttribute(`color`,new y(new Float32Array(this.c),3)),e.setAttribute(`part`,new y(new Float32Array(this.part),1)),e.setIndex(new y(new Uint16Array(this.i),1)),e}};function le(e){let t=new Z,n=[1,1,1],r=[.04,.06,.1],i=[.02,.02,.025],a=[4.45,3.9,4.2][e],o=[1.78,1.68,1.66][e],s=[1.42,1.48,1.78][e];t.box(0,0,a,o,.3,.86,n,0,.06),t.box(e===2?.2:-.2,0,a*(e===2?.72:.5),o*.9,.86,s,n,0,e===2?.1:.5),t.box(e===2?.2:-.2,0,a*(e===2?.72:.5)+.02,o*.92,.95,s-.07,r,1,e===2?.1:.5);for(let e of[1,-1])for(let n of[1,-1])t.box(e*a*.32,n*(o/2-.1),.7,.26,0,.62,i,4);t.box(0,0,a+.02,o-.1,.18,.34,i,4);for(let e of[1,-1])t.box(a/2,e*(o/2-.3),.06,.34,.56,.72,[1,.95,.8],2),t.box(-a/2,e*(o/2-.3),.06,.4,.62,.74,[1,.05,.04],3);return t.geometry()}var ue=`
  attribute vec3 color; attribute float part; attribute vec3 tint; attribute float brake;
  varying vec3 vWorld; varying vec3 vNormal; varying vec3 vColor; varying float vPart; varying vec3 vTint; varying float vBrake;
  void main() {
    vec4 p = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = p.xyz;
    vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    vColor = color; vPart = part; vTint = tint; vBrake = brake;
    gl_Position = projectionMatrix * viewMatrix * p;
  }`,de=`
  uniform sampler2D uLight; uniform vec4 uLightBox; uniform float uMirror;
  varying vec3 vWorld; varying vec3 vNormal; varying vec3 vColor; varying float vPart; varying vec3 vTint; varying float vBrake;
  vec3 fogged(vec3 c, vec3 world) {
    float d = distance(world.xz, cameraPosition.xz);
    return mix(c, vec3(0.085, 0.08, 0.125), smoothstep(60.0, 230.0, d) * 0.95);
  }
  void main() {
    if (uMirror > 0.5 && vWorld.y > -0.02) discard;
    vec3 N = normalize(vNormal);
    if (uMirror > 0.5) N.y = -N.y;
    float part = floor(vPart + 0.5);
    vec2 game = vec2(vWorld.x, -vWorld.z);
    vec3 t = texture2D(uLight, (game - uLightBox.xy) / uLightBox.zw).rgb;
    vec3 L = t * t * 3.0;
    vec3 V = normalize(cameraPosition - vWorld);
    float rim = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 3.0);
    vec3 c; vec3 emissive = vec3(0.0);
    vec3 amb = vec3(0.02, 0.028, 0.055);
    if (part < 0.5) { vec3 base = vTint * 0.55; c = base * (amb * 4.0 + L * 3.2) + rim * (vec3(0.05, 0.06, 0.1) + L * 0.6) + vec3(0.03) * max(N.y, 0.0) * base; }
    else if (part < 1.5) { c = vec3(0.01, 0.014, 0.025) + rim * (vec3(0.06, 0.08, 0.14) + L * 0.8); }
    else if (part < 2.5) { emissive = vec3(1.0, 0.92, 0.75) * 2.6; c = vec3(0.0); }
    else if (part < 3.5) { emissive = vec3(1.0, 0.06, 0.04) * (1.4 + vBrake * 2.4); c = vec3(0.0); }
    else { c = vColor * (amb * 3.0 + L * 1.5); }
    gl_FragColor = vec4(fogged(c + emissive, vWorld), 1.0);
  }`,fe=`
  varying vec2 vUv; varying float vAlpha;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;                       // x a lo largo (0 = coche), y a lo ancho
    float along = vUv.x;
    float width = mix(0.18, 1.0, along);
    float cone = smoothstep(1.0, 0.0, abs(p.y) / width) * smoothstep(1.0, 0.1, along) * smoothstep(0.0, 0.06, along);
    float a = cone * cone * vAlpha;
    gl_FragColor = vec4(vec3(1.0, 0.9, 0.7) * a * 0.32, 1.0);
  }`,pe=class{city;heads;group=new f;overlay=new f;meshes=[];tints=[];brakes=[];cone;coneAlpha;lamps;lampColor;m=new u;color=new S;count=[0,0,0];constructor(e,n,r,i,a,o=40){this.city=e,this.heads=n;for(let e=0;e<3;e++){let n=le(e),s=new t(new Float32Array(o*3),3),c=new t(new Float32Array(o),1);n.setAttribute(`tint`,s),n.setAttribute(`brake`,c);let u=new l(n,new b({uniforms:{uLight:i,uLightBox:a,uMirror:r.uMirror},vertexShader:ue,fragmentShader:de}),o);u.frustumCulled=!1,u.count=0,this.meshes.push(u),this.tints.push(s),this.brakes.push(c),this.group.add(u)}let s=new C(1,1);s.rotateX(-Math.PI/2),s.translate(.5,0,0),this.coneAlpha=new t(new Float32Array(o),1),s.setAttribute(`alpha`,this.coneAlpha);let c=new l(s,new b({vertexShader:`attribute float alpha; varying vec2 vUv; varying float vAlpha; void main() { vUv = uv; vAlpha = alpha; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,fragmentShader:fe,transparent:!0,blending:2,depthWrite:!1,polygonOffset:!0,polygonOffsetFactor:-2,polygonOffsetUnits:-2}),o);c.frustumCulled=!1,c.count=0,c.renderOrder=4,this.cone=c,this.overlay.add(c);let u=new C(.2,.2);this.lampColor=new t(new Float32Array(n.length*3*3),3),u.setAttribute(`aColor`,this.lampColor),this.lamps=new l(u,new b({vertexShader:`attribute vec3 aColor; varying vec3 vC; varying vec3 vWorld; void main() { vC = aColor; vec4 p = modelMatrix * instanceMatrix * vec4(position, 1.0); vWorld = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,fragmentShader:`varying vec3 vC; varying vec3 vWorld; void main() { float d = distance(vWorld.xz, cameraPosition.xz); gl_FragColor = vec4(mix(vC, vec3(0.085, 0.08, 0.125), smoothstep(60.0, 230.0, d) * 0.95), 1.0); }`,side:2}),n.length*3),this.lamps.frustumCulled=!1,n.forEach((e,t)=>{let n=Math.atan2(e.nx,-e.ny);for(let r=0;r<3;r++)this.m.makeRotationY(n),this.m.setPosition(e.x,e.z+.28-r*.3,-e.y),this.lamps.setMatrixAt(t*3+r,this.m)}),this.lamps.instanceMatrix.needsUpdate=!0,this.group.add(this.lamps)}update(e){let t=this.lampColor.array;if(this.heads.forEach((n,r)=>{let i=s(this.city.intersections[n.it],n.axis,e?.time??0),a=i===`red`?0:i===`yellow`?1:2,o=[[1.5,.1,.07],[1.5,.95,.12],[.15,1.6,.6]];for(let e=0;e<3;e++){let n=e===a?1.4:.05;t[(r*3+e)*3]=o[e][0]*n,t[(r*3+e)*3+1]=o[e][1]*n,t[(r*3+e)*3+2]=o[e][2]*n}}),this.lampColor.needsUpdate=!0,!e)return;this.count[0]=this.count[1]=this.count[2]=0;let n=0;for(let t of e.cars){let e=t.model,r=this.count[e]++;this.m.makeRotationY(t.heading),this.m.setPosition(t.x,.16,-t.y),this.meshes[e].setMatrixAt(r,this.m),this.color.setHSL(t.color,t.color>.7?0:.55,t.color>.7?.8:.45);let i=this.tints[e].array;i[r*3]=this.color.r,i[r*3+1]=this.color.g,i[r*3+2]=this.color.b,this.brakes[e].array[r]=+!!t.braking,n++}for(let e=0;e<3;e++){let t=this.meshes[e];t.count=this.count[e],t.instanceMatrix.needsUpdate=!0,this.tints[e].needsUpdate=!0,this.brakes[e].needsUpdate=!0}this.updateCones(e)}updateCones(e){let t=this.coneAlpha.array,n=new u,r=new u;e.cars.forEach((e,i)=>{r.makeRotationY(e.heading),n.makeScale(15,1,7.5),n.premultiply(r),n.setPosition(e.x+Math.cos(e.heading)*2.2,.03,-(e.y+Math.sin(e.heading)*2.2)),this.cone.setMatrixAt(i,n),t[i]=1}),this.cone.count=e.cars.length,this.cone.instanceMatrix.needsUpdate=!0,this.coneAlpha.needsUpdate=!0}},Q=24*Math.PI/180,$=22,me=class{city;constructor(e){this.city=e}at(e,t){for(let n of this.city.roads)if((n.axis===`y`?Math.abs(e-n.at):Math.abs(t-n.at))<n.width/2)return .7;return .2}},he=class extends w{perspective=new x($,2,8,500);orthographic=new T(-20,20,10,-10,1,220);camera=this.perspective;world=new f;shared=O();reflection={uReflection:{value:null},uResolution:{value:new D(1,1)}};target;blank=I();effects;car;sun;shadowFloor;roll=0;background=new S;hidden=[];clear=new S(.018,.03,.055);ortho=!1;camMode=0;chaseYaw=0;chaseStarted=!1;sky;trafficView;async load(e){let t=`./assets/`;this.renderer.shadowMap.enabled=!0,this.renderer.shadowMap.type=1;let n=te(this.renderer),a=this.track.data.lamps,o=this.track.city,[s,l]=await Promise.all([e(new c().loadAsync(`${t}smoke.webp`)),e(A.load(`${t}kestrel.glb`,this.world,this.scene,n,a))]);s.magFilter=i,this.car=l,this.target=new r(2,2,{depthBuffer:!0}),this.reflection.uReflection.value=this.target.texture;let u=G(),f={uLight:{value:u},uLightBox:{value:[0,0,1,1]},uAtlas:{value:u},...this.reflection},p=ae(o,ie(this.shared,f)),h=ce(o,p.sources);f.uLight.value=h.texture,f.uLightBox.value=h.box;for(let e of p.meshes)this.world.add(e);this.trafficView=new pe(o,p.heads,this.shared,f.uLight,f.uLightBox),this.world.add(this.trafficView.group),this.scene.add(this.trafficView.overlay),this.scene.add(this.world,j(this.track.data,this.shared)),this.sky=M(this.shared),this.scene.add(this.sky),this.effects=new N(this.scene,s,a,new me(o),8),this.sun=new m(0xffffff,0),this.sun.castShadow=!0,this.sun.shadow.mapSize.set(512,512);let _=this.sun.shadow.camera;_.left=_.bottom=-5,_.right=_.top=5,_.near=1,_.far=30,this.shadowFloor=new d(new C(12,12),new g({opacity:.5,depthWrite:!1})),this.shadowFloor.rotation.x=-Math.PI/2,this.shadowFloor.position.y=.016,this.shadowFloor.receiveShadow=!0,this.shadowFloor.renderOrder=3,this.scene.add(this.sun,this.sun.target,this.shadowFloor),this.camMode=2,this.resize(),this.effects.warm(!0),this.renderer.initTexture(s),this.renderer.compile(this.scene,this.perspective),this.effects.warm(!1)}resize(){if(super.resize(),!this.target)return;let e=this.renderer.getDrawingBufferSize(new D);this.reflection.uResolution.value.copy(e);let t=this.quality===0?.5:.34;this.target.setSize(Math.max(2,Math.round(e.x*t)),Math.max(2,Math.round(e.y*t)))}update({car:t,input:n,contact:r,dt:i,time:a,traffic:s}){let c=this.rig;this.trafficView.update(s??null),i>0&&this.effects.update(t,n,r,i,c),this.particles=this.effects.particles,this.car.update(t,n,i);let l=this.shared;l.uTime.value=a,l.uCar.value.set(t.x,-t.y),l.uDir.value.set(Math.cos(t.heading),-Math.sin(t.heading)),l.uBrake.value=n.brake>.1&&e(t).u>.5||n.handbrake?1:0;let u=Math.hypot(t.vx,t.vy)>6?o(_(t)*.035,-.028,.028):0;this.roll+=(u-this.roll)*(1-Math.exp(-i*3));let d=c.viewW/c.viewH,f=k[this.camMode<1?2:this.camMode]??k[2];if(`back`in f)this.chaseCamera(f,t,d,i);else{this.effects.streakView=null,this.sky.visible=!1;let e=c.camX+c.shakeX,t=-c.camY+c.shakeY,n=c.viewH*Math.cos(Q)/(2*Math.tan($*Math.PI/360));if(this.ortho){let e=this.orthographic;e.right=c.viewW/2,e.left=-e.right,e.top=c.viewH*Math.cos(Q)/2,e.bottom=-e.top,this.camera=e}else this.perspective.fov=$,this.perspective.near=8,this.perspective.aspect=d,this.camera=this.perspective;this.camera.position.set(e,n*Math.cos(Q),t+n*Math.sin(Q)),this.camera.lookAt(e,0,t),this.camera.rotateZ(this.roll),this.camera.updateProjectionMatrix()}let{l:p}=P(this.track.data.lamps,t.x,t.y)[0],m=p.x-t.x,h=p.y-t.y,g=Math.hypot(m,h)||1,v=Math.min(1.1,g/p.z);this.sun.position.set(t.x+m/g*v*10,10,-(t.y+h/g*v*10)),this.sun.target.position.set(t.x,0,-t.y),this.shadowFloor.position.set(t.x,.016,-t.y)}chaseCamera(e,t,n,r){let i=this.rig,a=Math.hypot(t.vx,t.vy),s=t.heading;if(a>4){let e=Math.atan2(t.vy,t.vx)-t.heading;e=Math.atan2(Math.sin(e),Math.cos(e)),s=t.heading+e*.62*o((a-4)/8,0,1)}this.chaseStarted||=(this.chaseYaw=s,!0);let c=Math.atan2(Math.sin(s-this.chaseYaw),Math.cos(s-this.chaseYaw));this.chaseYaw+=c*(1-Math.exp(-r*4.4));let l=Math.cos(this.chaseYaw),u=Math.sin(this.chaseYaw),d=o(a/34,0,1),f=e.back+d*1.4,p=e.up+d*.2,m=t.x+i.shakeX,h=t.y+i.shakeY;this.perspective.near=.3,this.perspective.fov=e.fov+d*e.widen,this.perspective.aspect=n,this.camera=this.perspective,this.camera.position.set(m-l*f,p,-(h-u*f)),this.camera.lookAt(t.x+l*e.ahead,e.lift,-(t.y+u*e.ahead)),this.camera.rotateZ(this.roll*1.6),this.camera.updateProjectionMatrix(),this.sky.visible=!0,this.sky.position.copy(this.camera.position),i.camX=t.x,i.camY=t.y,this.effects.streakView={camX:t.x,camY:t.y,viewW:20,viewH:14}}render(){let e=this.renderer;e.info.reset();let t=e.getClearColor(this.background);this.shared.uMirror.value=1,this.world.scale.y=-1;let n=this.hidden;n.length=0;for(let e of this.scene.children)e===this.world||e===this.sun||e===this.sky||e.type===`Mesh`&&e.renderOrder===9||(n.push(e,e.visible),e.visible=!1);e.shadowMap.autoUpdate=!1,this.reflection.uReflection.value=this.blank,e.setRenderTarget(this.target),e.setClearColor(this.clear,1),e.render(this.scene,this.camera),e.setRenderTarget(null),this.reflection.uReflection.value=this.target.texture,e.setClearColor(t,1);for(let e=0;e<n.length;e+=2)n[e].visible=n[e+1];this.world.scale.y=1,this.shared.uMirror.value=0,e.shadowMap.autoUpdate=!0,e.render(this.scene,this.camera)}};export{he as ViewC};