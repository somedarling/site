'use strict';

// ナチュラル補正の処理と既定値は、提供されたMUSE版HTMLに基づく。
const MuseNatural=(()=>{
  const NATURAL_ADJ = {
    bright:10, contrast:4, sat:4, temp:5,
    paper:30, shadow:20, lift:6, line:8, sharp:10, denoise:3, paperTex:26,
    morning:75, wbR:1.01, wbG:0.99, wbB:0.99
  };
  const clamp=(v,a,b)=>v<a?a:(v>b?b:v);
  const clamp255=(v)=>v<0?0:(v>255?255:v);
  function mkCanvas(w,h){ const c=document.createElement('canvas'); c.width=Math.max(1,Math.round(w)); c.height=Math.max(1,Math.round(h)); return c; }

  function boxBlur3(imgData){
    const w=imgData.width,h=imgData.height;
    const src=new Float32Array(imgData.data.length);
    for(let i=0;i<src.length;i++) src[i]=imgData.data[i];
    const tmp=new Float32Array(src.length);
    // 横
    for(let y=0;y<h;y++){
      const off=y*w*4;
      for(let x=0;x<w;x++){
        const xm=Math.max(0,x-1)*4, xp=Math.min(w-1,x+1)*4, xc=x*4;
        for(let ch=0;ch<3;ch++) tmp[off+xc+ch]=(src[off+xm+ch]+src[off+xc+ch]+src[off+xp+ch])/3;
      }
    }
    // 縦
    const out=new Float32Array(src.length);
    for(let y=0;y<h;y++){
      const ym=Math.max(0,y-1)*w*4, yc=y*w*4, yp=Math.min(h-1,y+1)*w*4;
      for(let i=0;i<w*4;i++) out[yc+i]=(tmp[ym+i]+tmp[yc+i]+tmp[yp+i])/3;
    }
    return out;
  }
  /* 大きな半径のぼかし：スライディングウィンドウ方式のボックスぼかしを
     横・縦に2回ずつ重ね、ガウスぼかしに近いなだらかな下地を作る。
     半径が大きくても計算量がほぼ変わらない方式で、RGBのFloat32配列を返す。
     紙目抑制で「粗い紙目まで含めた細部」を取り出すための下地に使う */
  function boxBlurWide(imgData, radius){
    const w=imgData.width, h=imgData.height, d=imgData.data;
    let cur=new Float32Array(w*h*3);
    for(let i=0,j=0;i<d.length;i+=4,j+=3){ cur[j]=d[i]; cur[j+1]=d[i+1]; cur[j+2]=d[i+2]; }
    return boxBlurWideArr(cur, w, h, radius);
  }
  /* Float32のRGB配列（w*h*3）に対する大きな半径のぼかし。
     紙目抑制で「細かい下地のさらにもう一段なだらかな下地」を作るのに使う */
  function boxBlurWideArr(cur, w, h, radius){
    const tmp=new Float32Array(cur.length);
    const win=2*radius+1, inv=1/win;
    for(let pass=0;pass<2;pass++){
      // 横方向（cur → tmp）：窓を1画素ずつずらしながら合計を更新する
      for(let y=0;y<h;y++){
        const row=y*w*3;
        for(let ch=0;ch<3;ch++){
          let acc=0;
          for(let k=-radius;k<=radius;k++){
            const xx=clamp(k,0,w-1);
            acc+=cur[row+xx*3+ch];
          }
          for(let x=0;x<w;x++){
            tmp[row+x*3+ch]=acc*inv;
            const xa=x-radius<0?0:x-radius;
            const xb=x+radius+1>=w?w-1:x+radius+1;
            acc+=cur[row+xb*3+ch]-cur[row+xa*3+ch];
          }
        }
      }
      // 縦方向（tmp → cur）
      for(let x=0;x<w;x++){
        for(let ch=0;ch<3;ch++){
          let acc=0;
          for(let k=-radius;k<=radius;k++){
            const yy=clamp(k,0,h-1);
            acc+=tmp[(yy*w+x)*3+ch];
          }
          for(let y=0;y<h;y++){
            cur[(y*w+x)*3+ch]=acc*inv;
            const ya=y-radius<0?0:y-radius;
            const yb=y+radius+1>=h?h-1:y+radius+1;
            acc+=tmp[(yb*w+x)*3+ch]-tmp[(ya*w+x)*3+ch];
          }
        }
      }
    }
    return cur;
  }
  /* 1チャンネル（輝度など）のFloat32配列に対する大きな半径のぼかし。
     boxBlurWideArr と同じスライディングウィンドウ方式（横・縦2回ずつ）で、
     紙目抑制の「輪郭のまとまり具合」の判定に使う */
  function boxBlurGrayArr(cur, w, h, radius){
    const tmp=new Float32Array(cur.length);
    const win=2*radius+1, inv=1/win;
    for(let pass=0;pass<2;pass++){
      // 横方向（cur → tmp）
      for(let y=0;y<h;y++){
        const row=y*w;
        let acc=0;
        for(let k=-radius;k<=radius;k++){
          const xx=clamp(k,0,w-1);
          acc+=cur[row+xx];
        }
        for(let x=0;x<w;x++){
          tmp[row+x]=acc*inv;
          const xa=x-radius<0?0:x-radius;
          const xb=x+radius+1>=w?w-1:x+radius+1;
          acc+=cur[row+xb]-cur[row+xa];
        }
      }
      // 縦方向（tmp → cur）
      for(let x=0;x<w;x++){
        let acc=0;
        for(let k=-radius;k<=radius;k++){
          const yy=clamp(k,0,h-1);
          acc+=tmp[yy*w+x];
        }
        for(let y=0;y<h;y++){
          cur[y*w+x]=acc*inv;
          const ya=y-radius<0?0:y-radius;
          const yb=y+radius+1>=h?h-1:y+radius+1;
          acc+=tmp[yb*w+x]-tmp[ya*w+x];
        }
      }
    }
    return cur;
  }
  function blurredCopyData(src, targetLong){
    // 大きく縮小→拡大して、周辺の色・明るさを表す大きなぼかしを作る
    const m=Math.max(src.width,src.height);
    const k=Math.min(1, targetLong/Math.max(1,m));
    const sw=Math.max(4,Math.round(src.width*k)), sh=Math.max(4,Math.round(src.height*k));
    const small=mkCanvas(sw,sh);
    small.getContext('2d').drawImage(src,0,0,sw,sh);
    const big=mkCanvas(src.width,src.height), bx=big.getContext('2d');
    bx.imageSmoothingEnabled=true; bx.imageSmoothingQuality='high';
    bx.drawImage(small,0,0,src.width,src.height);
    bx.drawImage(small,0,0,src.width,src.height);
    const data=bx.getImageData(0,0,src.width,src.height).data;
    small.width=0;big.width=0;
    return data;
  }
  function applyAdjustments(src, adj){
    const w=src.width,h=src.height;
    const work=mkCanvas(w,h), wx=work.getContext('2d');
    wx.drawImage(src,0,0);
    const imgData=wx.getImageData(0,0,w,h);
    const d=imgData.data;
    const n=w*h;

    /* 影の軽減：大きなぼかしで照明ムラを推定し、割って均す */
    if(adj.shadow>0){
      const illum=blurredCopyData(src,48);
      let sum=0; const lumArr=new Float32Array(n);
      for(let i=0;i<n;i++){ const L=0.2126*illum[i*4]+0.7152*illum[i*4+1]+0.0722*illum[i*4+2]; lumArr[i]=L; sum+=L; }
      const avg=sum/n, k=adj.shadow/100;
      for(let i=0;i<n;i++){
        const L=lumArr[i];
        if(L<4) continue;
        let gain=Math.pow(avg/L, k*0.5);
        gain=clamp(gain,0.82,1.35);
        /* ハイライト保護：まわりよりずっと明るい画素（服の白い模様など）は
           影と間違えて持ち上げると白くふわっとにじむので、ゲインを弱める */
        const Lp=0.2126*d[i*4]+0.7152*d[i*4+1]+0.0722*d[i*4+2];
        const protect=clamp(1-(Lp-L-26)/72,0,1);
        const g2=1+(gain-1)*protect;
        if(g2===1) continue;
        d[i*4]=clamp255(d[i*4]*g2); d[i*4+1]=clamp255(d[i*4+1]*g2); d[i*4+2]=clamp255(d[i*4+2]*g2);
      }
    }

    /* 細かい粒と中間スケールの明暗を分け、輪郭付近では抑制を弱める。 */
    if(adj.paperTex>0){
      const strength=clamp(adj.paperTex/100,0,1);
      const sEff=Math.pow(strength,1.2)*0.78; // 低〜中ではごく弱く、上限も抑えてぼかしを最小化
      // 紙目は写真の大きさに比例して写るので、下地の半径も画像サイズに比例させる（小さめに取る）
      const maxDim=Math.max(w,h);
      const rFine=clamp(Math.round(maxDim/520),2,3);  // 細かい帯域の下地（粒だけを狙う・広げない）
      const rMid=clamp(Math.round(maxDim/260),3,7);  // 中くらいの帯域の下地（以前の約半分）
      const fineF=boxBlurWide(imgData,rFine);
      const midF=boxBlurWideArr(new Float32Array(fineF), w, h, rMid);
      /* 輪郭保護のための下準備：下地の明るさと、下地からのずれ・その平均 */
      const lumMidA=new Float32Array(n);
      const devA=new Float32Array(n);
      for(let i=0,j=0,p=0;i<d.length;i+=4,j+=3,p++){
        const fr=fineF[j], fg=fineF[j+1], fb=fineF[j+2];
        const mr=midF[j], mg=midF[j+1], mb=midF[j+2];
        lumMidA[p]=0.2126*mr+0.7152*mg+0.0722*mb;
        const lumF=0.2126*(d[i]-fr)+0.7152*(d[i+1]-fg)+0.0722*(d[i+2]-fb);
        const lumM=0.2126*(fr-mr)+0.7152*(fg-mg)+0.0722*(fb-mb);
        devA[p]=lumF+lumM;
      }
      const rProt=clamp(Math.round(maxDim/520),2,3);
      const devB=boxBlurGrayArr(devA, w, h, rProt);
      const TF=30; // 細かい帯域：少しでも明暗差がある所は塗り・線として守る（以前45→30で保護を強めた）
      const TM=20; // 中くらいの帯域：小さい変化でも塗りの濃淡として残す（以前30→20）
      for(let i=0,j=0,p=0;i<d.length;i+=4,j+=3,p++){
        const fr=fineF[j], fg=fineF[j+1], fb=fineF[j+2];
        const mr=midF[j], mg=midF[j+1], mb=midF[j+2];
        /* 輪郭保護：下地からのずれが大きい所／ずれがまとまっている所は守る */
        const aDev=Math.abs(devA[p])/32;
        const protDev=1/(1+aDev*aDev*aDev*aDev);
        const aCoh=Math.abs(devB[p])/13;
        const protCoh=1/(1+aCoh*aCoh);
        const protF=(0.3+0.7*protDev)*(0.5+0.5*protCoh);
        const protM=0.05+0.95*protDev;
        /* 細かい帯域（紙目の粒）：輪郭保護をかけた上で強めに抑える。
           色の差が大きい所（顔料の粒・色の斑点）は塗りの質感として弱める */
        const dfr=d[i]-fr, dfg=d[i+1]-fg, dfb=d[i+2]-fb;
        const lumF=0.2126*dfr+0.7152*dfg+0.0722*dfb;
        const chrMagF=Math.max(Math.abs(dfr-lumF), Math.abs(dfg-lumF), Math.abs(dfb-lumF));
        const aF=Math.abs(lumF)/TF;
        const cutF=sEff*0.62/(1+aF*aF)*clamp(1-chrMagF/20, 0.35, 1)*protF;
        /* 中くらいの帯域（粗い紙目のうねり）：輪郭の近くでは働かせず、
           紙らしい所（明るく色が薄い）でのみ穏やかに働かせる */
        const dmr=fr-mr, dmg=fg-mg, dmb=fb-mb;
        const lumM=0.2126*dmr+0.7152*dmg+0.0722*dmb;
        const chrMagM=Math.max(Math.abs(dmr-lumM), Math.abs(dmg-lumM), Math.abs(dmb-lumM));
        const gateC=clamp(1-chrMagM/15, 0, 1); // 色の変化がある所は塗りなので守る
        const x=p%w, y=(p/w)|0;
        const gxM=(x<w-2?lumMidA[p+2]:lumMidA[p])-(x>1?lumMidA[p-2]:lumMidA[p]);
        const gyM=(y<h-2?lumMidA[p+2*w]:lumMidA[p])-(y>1?lumMidA[p-2*w]:lumMidA[p]);
        const edgeM=clamp(1-(Math.hypot(gxM,gyM)-10)/46, 0, 1);
        const mxC=Math.max(mr,mg,mb), mnC=Math.min(mr,mg,mb);
        const satM=mxC>1?(mxC-mnC)/mxC:0;
        const paperW=clamp(1-satM*2.1, 0.18, 1)*clamp((lumMidA[p]-60)/110, 0.3, 1);
        const aM=Math.abs(lumM)/TM;
        const cutM=sEff*(0.05+0.13*paperW)/(1+aM*aM)*(0.25+0.75*gateC)*edgeM*protM;
        if(cutF<=0.01 && cutM<=0.01) continue;
        /* 明暗成分は cut の分だけ抑え、色成分はほぼ残して再合成する */
        const keepFL=1-cutF, keepFC=1-cutF*0.22;
        const keepML=1-cutM, keepMC=1-cutM*0.15;
        d[i]  = mr + (lumM*keepML + (dmr-lumM)*keepMC) + (lumF*keepFL + (dfr-lumF)*keepFC);
        d[i+1]= mg + (lumM*keepML + (dmg-lumM)*keepMC) + (lumF*keepFL + (dfg-lumF)*keepFC);
        d[i+2]= mb + (lumM*keepML + (dmb-lumM)*keepMC) + (lumF*keepFL + (dfb-lumF)*keepFC);
      }
    }

    /* ノイズ軽減：ぼかしと混ぜる量を最小限にした方式。
       以前は最大で約70%まで混ぜ、水彩の柔らかい境目（dlが小さい所）ほど
       強くぼけて見えた。今回は混ぜる上限を約1/3（0.32）に下げ、境目の
       判定も厳しく（150→90）して、少しでも色・明暗の差がある所では
       ほぼ混ぜない。プリセット側の初期値も 3〜5 程度まで下げたので、
       デフォルトでは実質ほぼ働かない。 */
    if(adj.denoise>0){
      const blurred=boxBlur3(imgData);
      const baseMix=clamp(adj.denoise/100,0,1)*0.32;
      for(let i=0;i<d.length;i+=4){
        const dl=Math.abs(d[i]-blurred[i])+Math.abs(d[i+1]-blurred[i+1])+Math.abs(d[i+2]-blurred[i+2]);
        const mix=baseMix*clamp(1-dl/90,0.04,1);
        d[i]  = d[i]  *(1-mix)+blurred[i]  *mix;
        d[i+1]= d[i+1]*(1-mix)+blurred[i+1]*mix;
        d[i+2]= d[i+2]*(1-mix)+blurred[i+2]*mix;
      }
    }

    /* 1画素ごとの補正 */
    const tempShift=adj.temp/100;               // -1(涼しい・青)〜+1(暖かい・黄)
    const gR=adj.wbR, gG=adj.wbG, gB=adj.wbB;
    /* 色温度の倍率：ホワイトバランス（色かぶりの打ち消し）とは分けて持ち、
       画素ごとに明るさで重み付けして自然にかける（下のループ内） */
    const tR=1+tempShift*0.15, tB=1-tempShift*0.15;
    const brightAdd=adj.bright*0.9;
    const cf= adj.contrast>=0 ? 1+adj.contrast/100 : 1+adj.contrast/220;
    const satF=1+adj.sat/100;
    const morningK=clamp((adj.morning||0)/100,0,1); // モーニング風の色域別補正の強さ（ナチュラル補正のみ）
    const gamma=1/(1+adj.lift/160);            // 暗部持ち上げ
    const lineK=adj.line/100;
    const paperK=adj.paper/100;
    const gammaLUT=new Uint8Array(256);
    for(let i=0;i<256;i++) gammaLUT[i]=Math.round(255*Math.pow(i/255,gamma));
    /* 紙マスク用：まわりの色をぼかして見た「色の濃さ」と「明るさ」。
       色に囲まれた白い部分（服の白いハイライトなど）を紙と間違えて持ち上げ、
       白くふわっとにじませないために使う */
    let fieldSat=null, fieldLum=null;
    if(paperK>0){
      const fd=blurredCopyData(src,44);
      fieldSat=new Float32Array(n); fieldLum=new Float32Array(n);
      for(let i=0;i<n;i++){
        const fr=fd[i*4], fg=fd[i*4+1], fb=fd[i*4+2];
        const fmx=Math.max(fr,fg,fb), fmn=Math.min(fr,fg,fb);
        fieldSat[i]= fmx>1 ? (fmx-fmn)/fmx : 0;
        fieldLum[i]= 0.2126*fr+0.7152*fg+0.0722*fb;
      }
    }
    for(let i=0;i<n;i++){
      const o=i*4;
      let r=d[o], g=d[o+1], b=d[o+2];
      // 線の濃さ：暗い画素ほど少し濃く
      if(lineK>0){
        const L0=(0.2126*r+0.7152*g+0.0722*b)/255;
        const dark=(1-L0)*(1-L0);
        const m=1-lineK*0.38*dark;
        r*=m; g*=m; b*=m;
      }
      // ホワイトバランス
      r*=gR; g*=gG; b*=gB;
      /* 色温度：中間調を中心にかけ、白い紙や真っ暗な影では控えめにする。
         一律に倍率をかけると紙まで黄ばんで見えたり影が色転びしたりするので、
         明るさに応じた重みで「自然な暖かさ・涼しさ」だけを足す */
      if(tempShift!==0){
        const Lt=(0.2126*r+0.7152*g+0.0722*b)/255;
        const tw=clamp(1.12-Math.abs(Lt-0.46)*1.05, 0.3, 1);
        r*=1+(tR-1)*tw; b*=1+(tB-1)*tw;
      }
      // 明るさ（ガンマで暗部を持ち上げつつ全体も）
      r=gammaLUT[clamp255(Math.round(r))]; g=gammaLUT[clamp255(Math.round(g))]; b=gammaLUT[clamp255(Math.round(b))];
      r+=brightAdd; g+=brightAdd; b+=brightAdd;
      // コントラスト
      r=(r-128)*cf+128; g=(g-128)*cf+128; b=(b-128)*cf+128;
      // 彩度
      if(satF!==1){
        const L=0.2126*r+0.7152*g+0.0722*b;
        r=L+(r-L)*satF; g=L+(g-L)*satF; b=L+(b-L)*satF;
      }
      /* モーニング風の色域別補正（ナチュラル補正の中心）。
         一律の暖色フィルターや一律の彩度上げではなく、明度・彩度・色相ごとに変える：
         ・トーンカーブ：ハイライト側（紙の白）を持ち上げて灰色っぽさを取り、
           中間調はごく軽く締め、影側（セピアの描線）はほぼ動かさず残す。
         ・自然な彩度（ビブランス）：くすんだ色ほど持ち上げ、すでに鮮やかな色は
           上げすぎない。淡い色（彩度がとても低い部分）は持ち上げを弱めて残し、
           肌色の色域はさらに抑えて、淡い肌色が濃くならないようにする。
         ・色域別：青緑（140〜205°）とピンク（295〜350°）は適度に鮮やかにし、
           青（205〜250°）は少しだけ青緑寄りに寄せてくすみを取る。
         ・温かみは「色のある中間調」にだけ足す：色の薄い紙の白にはかけないので、
           全体が黄色くなるのではなく、彩色部分の温かみだけが引き出される。 */
      if(morningK>0){
        const rr=clamp255(r)/255, gg=clamp255(g)/255, bb=clamp255(b)/255;
        const mx=Math.max(rr,gg,bb), mn=Math.min(rr,gg,bb);
        const dlt=mx-mn;
        let Lh=(mx+mn)/2;
        let Sh=0, Hh=0;
        if(dlt>0){
          const den=1-Math.abs(2*Lh-1);
          Sh= den>0.001 ? dlt/den : 1;
          if(mx===rr) Hh=60*(((gg-bb)/dlt)%6);
          else if(mx===gg) Hh=60*((bb-rr)/dlt+2);
          else Hh=60*((rr-gg)/dlt+4);
          if(Hh<0) Hh+=360;
        }
        // トーンカーブ（明度）：紙の白を持ち上げ、影は残す
        let Ln=Lh + morningK*(0.030*Math.sin((Lh-0.5)*Math.PI) + 0.085*Lh*Lh*Lh);
        Ln=clamp(Ln,0,1);
        // 自然な彩度：くすみほど上げ、淡い色と肌色は守る
        const paleG=0.45+0.55*clamp(Sh/0.25,0,1);
        const skinG=(Hh>=8&&Hh<=48&&Lh>0.30&&Lh<0.88)?0.55:1;
        let satMul=1+morningK*0.38*(1-clamp(Sh,0,1))*paleG*skinG;
        // 色域別の鮮やかさ：青緑とピンクを中心に
        if(Hh>=140&&Hh<=205) satMul*=1+morningK*0.20;
        else if(Hh>=90&&Hh<140) satMul*=1+morningK*0.12;
        if(Hh>=295&&Hh<=350) satMul*=1+morningK*0.18;
        else if(Hh>350||Hh<=12) satMul*=1+morningK*0.08;
        const Sn=clamp(Sh*satMul,0,1);
        // 青だけ少し青緑寄りに（それ以外の色相は動かさない）
        let Hn=Hh;
        if(Hh>205&&Hh<=250) Hn=Hh-morningK*4;
        // HSL → RGB
        const C=(1-Math.abs(2*Ln-1))*Sn;
        const X=C*(1-Math.abs(((Hn/60)%2)-1));
        const mm=Ln-C/2;
        let r1=0,g1=0,b1=0;
        if(Hn<60){ r1=C; g1=X; }
        else if(Hn<120){ r1=X; g1=C; }
        else if(Hn<180){ g1=C; b1=X; }
        else if(Hn<240){ g1=X; b1=C; }
        else if(Hn<300){ r1=X; b1=C; }
        else { r1=C; b1=X; }
        r=(r1+mm)*255; g=(g1+mm)*255; b=(b1+mm)*255;
        // 温かみは彩色部分の中間調だけに（紙の白にはかけない）
        const cw=clamp(Sn*2.2,0,1)*clamp(1.15-Math.abs(Ln-0.48)*1.5,0.25,1);
        if(cw>0){ const wk=morningK*0.035*cw; r*=1+wk; b*=1-wk; }
      }
      // 紙を白く：明るく色の薄い画素だけを持ち上げ、色みを抜く
      if(paperK>0){
        const mx=Math.max(r,g,b), mn=Math.min(r,g,b);
        const satv=mx>1?(mx-mn)/mx:0;
        /* 明るさの判定にはぼかした明るさも使う：境界の画素が
           白く広がって見える（にじみ）のを防ぐため */
        const lumW=Math.min(0.2126*r+0.7152*g+0.0722*b, fieldLum[i]+30);
        let p=clamp((lumW-138)/110,0,1)*clamp(1-satv*2.4,0,1);
        /* まわりが色の濃い場所にある白は「紙」ではなくハイライトとして守る */
        p*=clamp(1.15-fieldSat[i]*2.8,0,1);
        p=p*p*(3-2*p);
        const liftP=p*paperK*0.75;
        r+=(255-r)*liftP; g+=(255-g)*liftP; b+=(255-b)*liftP;
        const desat=p*paperK*0.4;
        const L2=0.2126*r+0.7152*g+0.0722*b;
        r+=(L2-r)*desat; g+=(L2-g)*desat; b+=(L2-b)*desat;
      }
      d[o]=clamp255(r); d[o+1]=clamp255(g); d[o+2]=clamp255(b);
    }
    wx.putImageData(imgData,0,0);

    /* シャープ：アンシャープマスク（ハロと紙目の強調を抑える方式）
       紙目のような小さな明暗差にはほぼ効かせず、描線などはっきりした輪郭だけを
       持ち上げる。小さな差を一律に増幅すると紙目までざらついて見えるため、
       差が小さい画素では効きをなだらかに絞る（ソフトゲート）。全体の量も控えめにし、
       強い輪郭ほど頭打ちにして白い縁取り（ハロ）を出にくくする。 */
    if(adj.sharp>0){
      const before=wx.getImageData(0,0,w,h);
      let blurredF=boxBlur3(before);
      // ぼかしを2回重ねて輪郭の段差をなだらかにし、縁取りを出にくくする
      blurredF=boxBlur3(new ImageData(new Uint8ClampedArray(blurredF), w, h));
      const cd=before.data;
      const amt=adj.sharp/100*0.58;
      const T=42; // 強い輪郭ほど効きを頭打ちにする上限
      for(let i=0;i<cd.length;i+=4){
        // 輝度の細部が小さい所（紙目）は画素ごとゲートを閉じる
        const lumDiff=0.2126*(cd[i]-blurredF[i])+0.7152*(cd[i+1]-blurredF[i+1])+0.0722*(cd[i+2]-blurredF[i+2]);
        const gate=clamp((Math.abs(lumDiff)-7)/20,0,1);
        if(gate<=0) continue;
        const g2=gate*gate*(3-2*gate);
        for(let ch=0;ch<3;ch++){
          let e=(cd[i+ch]-blurredF[i+ch])*amt*g2;
          e=e/(1+Math.abs(e)/T);
          cd[i+ch]=clamp255(cd[i+ch]+e);
        }
      }
      wx.putImageData(before,0,0);
    }
    return work;
  }

  return {defaults:Object.freeze(NATURAL_ADJ),applyAdjustments};
})();
