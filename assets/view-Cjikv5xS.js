import{At as e,C as t,F as n,I as r,Mt as i,St as a,Tt as o,W as s,_ as c,b as l,ft as u,l as d,mt as f,n as p,p as m,r as h,rt as g,t as _,tt as v,u as y,w as b,wt as x}from"./index-DiQveX0w.js";import{a as S,i as C,n as w,r as T}from"./env-DP6k4c6K.js";var E={source:[3968,2688],atlas:[1980,528],tile:128,tiles:[[1024,128,2,2],[2304,128,134,2],[1280,384,266,2],[2688,384,398,2],[2816,384,530,2],[640,512,662,2],[768,512,794,2],[1280,512,926,2],[2304,512,1058,2],[2688,512,1190,2],[2816,512,1322,2],[2944,512,1454,2],[768,640,1586,2],[1536,640,1718,2],[1664,640,1850,2],[2304,640,2,134],[2688,640,134,134],[2816,640,266,134],[2688,768,398,134],[2816,768,530,134],[3328,768,662,134],[2688,896,794,134],[2816,896,926,134],[3200,896,1058,134],[3328,896,1190,134],[2688,1024,1322,134],[2816,1024,1454,134],[384,1152,1586,134],[512,1152,1718,134],[1152,1152,1850,134],[1280,1152,2,266],[1920,1152,134,266],[1920,1280,266,266],[384,1408,398,266],[512,1408,530,266],[640,1408,662,266],[768,1408,794,266],[896,1408,926,266],[2432,1408,1058,266],[3328,1408,1190,266],[2432,1536,1322,266],[3328,1536,1454,266],[512,1664,1586,266],[640,1664,1718,266],[512,1792,1850,266],[1024,1792,2,398],[2944,1792,134,398],[896,1920,266,398],[1024,1920,398,398],[1664,1920,530,398],[2304,1920,662,398],[2944,1920,794,398],[512,2048,926,398],[1664,2048,1058,398],[1792,2048,1190,398],[3200,2048,1322,398]]},D=34,O=.06,k=40,A=class{track;uniforms={uTime:{value:0}};over;overCar=new x;centers=new Float32Array(80);axes=new Float32Array(160);colors=new Float32Array(120);reflGeometry=new b;lampColors;constructor(e,n,r,i,a){this.track=n;let[o,l,u,d]=n.bounds,p=u-o,h=d-l,_=new Float32Array([o,l,p,h]);this.lampColors=n.lamps.map(e=>new m().setStyle(e.color,``));let v=new s(new g(p,h),new f({uniforms:{uBase:{value:r},uMask:{value:i},uTime:this.uniforms.uTime},vertexShader:`
        varying vec2 vUv; varying vec2 vWorld;
        void main() {
          vUv = uv;
          vec4 p = modelMatrix * vec4(position, 1.0);
          vWorld = vec2(p.x, -p.z);
          gl_Position = projectionMatrix * viewMatrix * p;
        }`,fragmentShader:`
        uniform sampler2D uBase; uniform sampler2D uMask; uniform float uTime;
        varying vec2 vUv; varying vec2 vWorld;
        void main() {
          float water = texture2D(uMask, vUv).g;
          vec2 p = vWorld;
          vec2 wave = vec2(sin(p.y * 2.1 + uTime * 1.3) + sin(p.x * 1.3 - uTime),
                           cos(p.x * 1.7 + uTime * 0.9) + sin(p.y * 1.1 + uTime * 0.6));
          vec3 c = texture2D(uBase, vUv + wave * water * 0.0007).rgb;
          float g = sin(dot(p, vec2(1.9, 0.7)) + uTime * 1.1 + wave.x) * sin(dot(p, vec2(-0.8, 2.3)) - uTime * 0.7 + wave.y);
          c += water * smoothstep(0.78, 1.0, g) * vec3(0.035, 0.085, 0.12);
          // Charcos: reflejan el cielo, con un filo de luz en el borde y ondas lentas.
          float wet = texture2D(uMask, vUv + wave * 0.00012).r;
          float pool = smoothstep(0.55, 0.9, wet);
          float rim = clamp((wet - texture2D(uMask, vUv + vec2(-0.0011, 0.0016)).r) * 1.7, 0.0, 1.0);
          float sheen = 0.5 + 0.5 * sin(p.x * 0.55 + p.y * 0.9 + wave.x * 0.8);
          c += pool * vec3(0.010, 0.022, 0.044) * (0.6 + sheen) + rim * vec3(0.075, 0.095, 0.13);
          c += pool * smoothstep(0.86, 1.0, g) * vec3(0.03, 0.05, 0.075);
          gl_FragColor = vec4(c, 1.0);
        }`}));v.rotation.x=-Math.PI/2,v.position.set((o+u)/2,0,-(l+d)/2),v.renderOrder=0,e.add(v);let y=new g(1,1);this.reflGeometry.index=y.index,this.reflGeometry.setAttribute(`position`,y.getAttribute(`position`));for(let[e,n,r]of[[`iCenter`,this.centers,2],[`iAxis`,this.axes,4],[`iColor`,this.colors,3]]){let i=new t(n,r);i.setUsage(c),this.reflGeometry.setAttribute(e,i)}let b=new s(this.reflGeometry,new f({uniforms:{uMask:{value:i},uBounds:{value:_},uTime:this.uniforms.uTime},vertexShader:`
        attribute vec2 iCenter; attribute vec4 iAxis; attribute vec3 iColor;
        varying vec2 vLocal; varying vec2 vWorld; varying vec3 vColor;
        void main() {
          vec2 dir = iAxis.xy, side = vec2(-dir.y, dir.x);
          vec2 p = iCenter + dir * position.x * iAxis.z + side * position.y * iAxis.w;
          vLocal = position.xy * 2.0; vWorld = p; vColor = iColor;
          gl_Position = projectionMatrix * viewMatrix * vec4(p.x, 0.006, -p.y, 1.0);
        }`,fragmentShader:`
        uniform sampler2D uMask; uniform float uBounds[4]; uniform float uTime;
        varying vec2 vLocal; varying vec2 vWorld; varying vec3 vColor;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
        }
        void main() {
          vec2 uv = (vWorld - vec2(uBounds[0], uBounds[1])) / vec2(uBounds[2], uBounds[3]);
          vec2 m = texture2D(uMask, uv).rg;
          float wet = max(m.r, m.g * 0.7);
          if (wet < 0.03) discard;
          float rip = noise(vWorld * 1.6 + m.g * uTime) - 0.5;
          vec2 q = vLocal + vec2(rip * 0.08, rip * 0.26 * (0.4 + m.g));
          float halo = max(0.0, 1.0 - dot(q, q));
          float core = max(0.0, 1.0 - q.y * q.y * 7.0 - q.x * q.x * 1.6);
          float sharp = smoothstep(0.55, 0.95, m.r) + m.g * 0.6;
          float grain = 0.9 + 0.2 * noise(vWorld * 7.0);
          float a = (halo * halo * 0.16 * wet + core * core * (0.42 * sharp + 0.07 * wet)) * grain;
          gl_FragColor = vec4(vColor * a, 1.0);
        }`,transparent:!0,blending:2,depthWrite:!1}));b.frustumCulled=!1,b.renderOrder=1,e.add(b),this.over=this.createOverhead(a),e.add(this.over)}createOverhead(e){let[t,r,i,a]=this.track.bounds,[o,c]=E.source,[l,u]=E.atlas,p=E.tile,m=[],h=[],g=[];E.tiles.forEach((e,n)=>{let[s,d,f,_]=e,v=t+s/o*(i-t),y=t+Math.min(s+p,o)/o*(i-t),b=a-d/c*(a-r),x=a-Math.min(d+p,c)/c*(a-r),S=Math.min(p,o-s),C=Math.min(p,c-d);m.push(v,0,-b,y,0,-b,y,0,-x,v,0,-x);let w=f/l,T=(f+S)/l,E=1-_/u,D=1-(_+C)/u;h.push(w,E,T,E,T,D,w,D);let O=n*4;g.push(O,O+2,O+1,O,O+3,O+2)});let _=new y;_.setAttribute(`position`,new d(new Float32Array(m),3)),_.setAttribute(`uv`,new d(new Float32Array(h),2)),_.setIndex(g),e.minFilter=n,e.generateMipmaps=!1;let v=new s(_,new f({uniforms:{uMap:{value:e},uCar:{value:this.overCar}},vertexShader:`
        varying vec2 vUv; varying vec2 vWorld;
        void main() {
          vUv = uv;
          vec4 p = modelMatrix * vec4(position, 1.0);
          vWorld = vec2(p.x, -p.z);
          gl_Position = projectionMatrix * viewMatrix * p;
        }`,fragmentShader:`
        uniform sampler2D uMap; uniform vec2 uCar;
        varying vec2 vUv; varying vec2 vWorld;
        void main() {
          vec4 c = texture2D(uMap, vUv);
          if (c.a < 0.01) discard;
          c.a *= 0.22 + 0.78 * smoothstep(2.2, 5.5, distance(vWorld, uCar));
          gl_FragColor = c;
        }`,transparent:!0,depthWrite:!1,depthTest:!1}));return v.frustumCulled=!1,v.renderOrder=20,v.position.y=6,v}update(e,t,n,r,i,a){this.uniforms.uTime.value=e,this.overCar.set(t.x,t.y),this.over.scale.set(1.06,1,1.06),this.over.position.set(-n*O,6,r*O);let o=0,s=(e,t,n,r,i,a,s,c,l)=>{o>=k||(this.centers.set([e,t],o*2),this.axes.set([n,r,i,a],o*4),this.colors.set([s,c,l],o*3),o++)},c=(e,t)=>{let o=e.z/(e.z+D),c=e.x+(n-e.x)*o,l=e.y+(r-e.y)*o;if(Math.abs(c-n)>i/2+5||Math.abs(l-r)>a/2+5)return;let u=n-e.x,d=r-e.y,f=Math.hypot(u,d),p=this.lampColors[t],m=Math.min(1.2,.35+e.power*.75);s(c,l,f>.5?u/f:0,f>.5?d/f:1,4.5+Math.min(6,f*.22),2.3,p.r*m,p.g*m,p.b*m)},l=Math.cos(t.heading),u=Math.sin(t.heading),d=(e,n,r,i,a,o,c)=>s(t.x+l*e-u*n,t.y+u*e+l*n,l,u,r,i,a,o,c);d(5.2,.55,6.5,.9,.34,.42,.55),d(5.2,-.55,6.5,.9,.34,.42,.55),d(-3.7,.55,3.6,.8,.75,.04,.08),d(-3.7,-.55,3.6,.8,.75,.04,.08),this.track.lamps.forEach(c),this.reflGeometry.instanceCount=o;for(let e of[`iCenter`,`iAxis`,`iColor`])this.reflGeometry.getAttribute(e).needsUpdate=!0}},j={atlas:[1024,640],layers:{body:{x:0,y:0,w:1024,h:512,meters:[4.8,2.4]},wheelF:{x:0,y:512,w:160,h:80,meters:[.75,.375]},wheelR:{x:176,y:512,w:160,h:80,meters:[.75,.375]}},wheels:{front:[1.15,.868],rear:[-1.3,.888]}};async function M(e){return Promise.all([`albedo`,`normal`,`mask`,`light`].map(async t=>{let i=await new a().loadAsync(`${e}car2d_${t}.webp`);return i.colorSpace=t===`albedo`?u:``,i.minFilter=r,i.magFilter=n,i.anisotropy=4,i}))}var N=`
  uniform vec4 uRegion;
  varying vec2 vUv; varying vec2 vWorld;
  void main() {
    vUv = uRegion.xy + uv * uRegion.zw;
    vec4 p = modelMatrix * vec4(position, 1.0);
    vWorld = vec2(p.x, -p.z);
    gl_Position = projectionMatrix * viewMatrix * p;
  }`,P=`
  uniform sampler2D uAlbedo, uNormal, uMask, uLight, uPanorama;
  uniform vec2 uHeading;            // (cos, sin) de la capa
  uniform vec3 uLampPos[3];         // (x, y, altura) en el mundo
  uniform vec3 uLampColor[3];
  uniform float uBrake;
  varying vec2 vUv; varying vec2 vWorld;
  const float PI = 3.14159265;

  vec3 panorama(vec3 r) {
    vec2 uv = vec2(atan(r.y, r.x) / (2.0 * PI) + 0.5, asin(clamp(r.z, -1.0, 1.0)) / PI + 0.5);
    vec3 c = textureLod(uPanorama, uv, 0.0).rgb;
    return pow(c, vec3(2.2));
  }

  void main() {
    vec4 albedo = texture2D(uAlbedo, vUv);
    if (albedo.a < 0.02) discard;
    vec3 n = texture2D(uNormal, vUv).xyz * 2.0 - 1.0;
    n.xy = vec2(n.x * uHeading.x - n.y * uHeading.y, n.x * uHeading.y + n.y * uHeading.x);
    n = normalize(n);
    vec3 mask = texture2D(uMask, vUv).rgb;
    vec3 lamps = texture2D(uLight, vUv).rgb;
    float paint = mask.r, glass = mask.g, metal = mask.b;

    vec3 view = vec3(0.0, 0.0, 1.0);
    vec3 r = reflect(-view, n);
    vec3 pos = vec3(vWorld, 0.9);
    vec3 diffuse = vec3(0.26, 0.30, 0.42) * (0.55 + 0.45 * n.z);
    diffuse += vec3(0.26, 0.34, 0.52) * max(dot(n, normalize(vec3(-0.5, 0.45, 0.74))), 0.0);
    vec3 spec = vec3(0.0);
    for (int i = 0; i < 3; i++) {
      vec3 d = uLampPos[i] - pos;
      float dist = length(d);
      vec3 l = d / dist;
      float att = 1.0 / (1.0 + dist * dist * 0.018);
      diffuse += uLampColor[i] * max(dot(n, l), 0.0) * att * 1.25;
      spec += uLampColor[i] * att * (pow(max(dot(r, l), 0.0), 60.0) * 2.4 + pow(max(dot(r, l), 0.0), 8.0) * 0.12);
    }
    float fresnel = pow(1.0 - clamp(n.z, 0.0, 1.0), 3.0);
    vec3 env = panorama(r);
    float reflectivity = paint * (0.09 + 0.6 * fresnel) + glass * (0.45 + 0.5 * fresnel) + metal * 0.7;

    vec3 color = albedo.rgb * diffuse * (1.0 - metal * 0.4) + env * reflectivity + spec * (paint + glass + metal * 0.6);
    color += lamps.r * vec3(1.0, 0.02, 0.05) * (0.9 + 2.6 * uBrake);
    color += lamps.g * vec3(1.6, 1.75, 2.1) + lamps.b * vec3(0.45, 1.3, 1.5);

    gl_FragColor = vec4(color, albedo.a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`,F=class{lamps;root=new l;body=new l;wheels=[];ground;materials=[];lampPos=[new o,new o,new o];lampColor=[new o,new o,new o];brake={value:0};roll=0;pitch=0;constructor(e,t,n){this.lamps=n;let[r,i,a,o]=t,c=w(),[u,d]=j.atlas,p=(e,t,n)=>{let l=j.layers[e],[p,m]=l.meters,h=new f({uniforms:{uAlbedo:{value:r},uNormal:{value:i},uMask:{value:a},uLight:{value:o},uPanorama:{value:c},uRegion:{value:[l.x/u,1-(l.y+l.h)/d,l.w/u,l.h/d]},uHeading:{value:new x(1,0)},uLampPos:{value:this.lampPos},uLampColor:{value:this.lampColor},uBrake:this.brake},vertexShader:N,fragmentShader:P,transparent:!0,depthWrite:!1,depthTest:!1});this.materials.push({material:h,steer:n});let _=new s(new g(p,m),h);return _.rotation.x=-Math.PI/2,_.renderOrder=t,_};for(let[e,t]of[[`front`,`wheelF`],[`rear`,`wheelR`]]){let[n,r]=j.wheels[e];for(let i of[1,-1]){let a=new l;a.position.set(n,.3,-r*i),a.add(p(t,5,e===`front`)),this.wheels.push(a),this.root.add(a)}}let m=p(`body`,6,!1);this.body.add(m),this.body.position.y=.8,this.root.add(this.body),this.ground=new T(e),e.add(this.root)}update(t,n,r){let{u:a}=e(t);this.root.position.set(t.x,0,-t.y),this.root.rotation.y=t.heading;let o=1-Math.exp(-r*8);this.roll+=(i(t.yawRate*a*.0042,-.075,.075)-this.roll)*o,this.pitch+=(i(t.accelLong*.0035,-.04,.04)-this.pitch)*o,this.body.position.x=-this.pitch*1.6,this.body.position.z=this.roll*1.3,this.wheels[0].rotation.y=t.steer,this.wheels[1].rotation.y=t.steer,this.brake.value=n.brake>.1&&a>.5||n.handbrake?1:0;for(let{material:e,steer:n}of this.materials){let r=t.heading+(n?t.steer:0);e.uniforms.uHeading.value.set(Math.cos(r),Math.sin(r))}let s=C(this.lamps,t.x,t.y);for(let e=0;e<3;e++){let{l:t,w:n}=s[e],r=i((n-s[3].w)/(n+1e-9)*2.5,0,1)*t.power;this.lampPos[e].set(t.x,t.y,t.z*.75);let a=parseInt(t.color.slice(1),16),o=e=>(e/255)**2.2;this.lampColor[e].set(o(a>>16),o(a>>8&255),o(a&255)).multiplyScalar(2.2*r)}this.ground.update(t,n,s)}},I=class extends _{camera=new v(-20,20,10,-10,1,200);scenery;effects;car;async load(e){let t=`./assets/`,[r,i,o,s,c]=await Promise.all([e(h(`${t}harbor_base.webp`,8)),e(h(`${t}harbor_mask.webp`)),e(h(`${t}harbor_over.webp`)),e(new a().loadAsync(`${t}smoke.webp`)),e(M(t))]);s.magFilter=n;let l=this.track.data.lamps,u=new p(i.image,this.track.data.bounds);this.scenery=new A(this.scene,this.track.data,r,i,o),this.effects=new S(this.scene,s,l,u,4.5),this.car=new F(this.scene,c,l),this.camera.rotation.x=-Math.PI/2,this.resize(),this.effects.warm(!0),this.renderer.initTexture(s),this.renderer.compile(this.scene,this.camera),this.effects.warm(!1)}update({car:e,input:t,contact:n,dt:r,time:i}){let a=this.rig;r>0&&this.effects.update(e,t,n,r,a),this.particles=this.effects.particles;let o=this.camera;o.left=-a.viewW/2,o.right=a.viewW/2,o.top=a.viewH/2,o.bottom=-a.viewH/2,o.position.set(a.camX+a.shakeX,60,-a.camY+a.shakeY),o.updateProjectionMatrix(),this.car.update(e,t,r),this.scenery.update(i,e,a.camX,a.camY,a.viewW,a.viewH)}render(){this.renderer.info.reset(),this.renderer.render(this.scene,this.camera)}};export{I as ViewA};