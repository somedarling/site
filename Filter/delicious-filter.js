/*
 * アナログ絵加工「デリシャス（ソフト）／デリシャス（強）（フォーカス）」
 * 画像補正の実装コード（JavaScript）
 *
 * 出典: Museスペース「アナログ絵加工」(anaroguhui-ozhi-si) の index.html
 * 書き出し日: 2026-12-21
 *
 * このファイルの内容は、アプリ本体の <script> から該当部分をそのまま
 * 抜き出したものである（先頭4スペースのインデントだけを取り除いた。
 * コメント・定数・計算式・処理順序は原文どおり）。
 * 収録範囲:
 *   1. 設定値の定数（DEFAULT_ADJ / NATURAL_ADJ / DELICIOUS_ADJ /
 *      DELICIOUS_STRONG_ADJ）
 *   2. 補助関数 clamp / clamp255 / mkCanvas
 *   3. 色補正パイプライン全文
 *      （boxBlur3 / boxBlurWide / boxBlurWideArr / boxBlurGrayArr /
 *        blurredCopyData / applyAdjustments）
 *   4. ワンタップ・プリセット一覧 PRESETS
 * 末尾の「使用例」だけは移植用に追加したもので、原文にはない。
 *
 * 前提: ブラウザの Canvas 2D API（document.createElement('canvas')、
 * getImageData / putImageData、drawImage の imageSmoothing）を使う。
 * 入力は補正前の画像を描いた canvas、出力は補正後の新しい canvas。
 * 画素値は sRGB の 0〜255（ガンマ符号化された値）のまま計算し、
 * リニア化はしない。輝度係数は Rec.709 の 0.2126 / 0.7152 / 0.0722。
 */
'use strict';

/* ============ 1. 設定値の定数 ============ */
const PREVIEW_MAX = 1600;
const DEFAULT_ADJ = {
  bright:0, contrast:0, sat:0, temp:0,
  paper:0, shadow:0, lift:0, line:0, sharp:0, denoise:0, paperTex:0, morning:0, delicious:0,
  /* デリシャス風の独立調整（スライダーに出す）。0で無効なので、
     他のプリセットでは今までどおり一切かからない */
  deliYellow:0, deliBlur:0, deliBlurRange:0, deliVignette:0, deliVignetteRange:0, deliSharp:0,
  wbR:1, wbG:1, wbB:1
};
/* ナチュラル補正（＝最初の自動加工）の内容。LINE Camera「モーニング」の
   仕上がりを目標にした、3例共通で使う固定プリセット。
   特定の原画に合わせた最適化はせず、どの絵にも同じ値を適用する。
   morning は色域別補正（後述）の強さで、スライダーには出さない内部値 */
const NATURAL_ADJ = {
  bright:10, contrast:4, sat:4, temp:5,
  paper:30, shadow:20, lift:6, line:8, sharp:10, denoise:3, paperTex:26,
  morning:75, wbR:1.01, wbG:0.99, wbB:0.99
};
/* デリシャス（ソフト）：LINE Camera「デリシャス」で加工した参考画像と原画を
   実測して合わせた固定プリセット。良好だった従来の「デリシャス風」の
   設定値をそのまま保存したものなので、ここの値は変えないこと。
   周辺ぼかしと周辺減光は控えめで、イラストや手帳全体をきれいに仕上げる。
   参考画像では
   ・紙の白は赤みではなく、RとGがほぼ等しく青だけが低いクリーム色
   ・茶色・橙の色相が黄色側へ約+9°寄り、黄土色っぽくなる
   ・明るさと鮮明さは中心で最も強く、四辺・四隅へ向かってなだらかに弱まる
     （周辺ぼかし＋周辺減光＋中央シャープの放射状の効き方）
   ことが分かったので、色温度の赤寄せではなく黄色方向の色調整と、
   中心からの距離で強さが変わる処理（後述）で再現する。
   delicious は色域別補正＋局所コントラストの強さで、morning と同じく
   スライダーには出さない内部値。黄色味・周辺ぼかし（強さ／範囲）・
   周辺減光（強さ／範囲）・中央シャープネスは、それぞれ独立した
   スライダーで後から調整できる（初期値はここで入れる）。
   紙目抑制とノイズ軽減は低めにして、原画のにじみや紙の質感を潰さない */
const DELICIOUS_ADJ = {
  bright:11, contrast:9, sat:11, temp:5,
  paper:34, shadow:22, lift:6, line:14, sharp:52, denoise:3, paperTex:14,
  delicious:88,
  deliYellow:60, deliBlur:38, deliBlurRange:44,
  deliVignette:50, deliVignetteRange:55, deliSharp:65
};
/* デリシャス（強）（フォーカス）：色調補正・黄色味・中央のシャープネスは
   ソフトとまったく共通で、周辺ぼかしと周辺減光の強さ・範囲だけを強くする。
   ソフトの設定を土台にこの4項目だけを上書きするので、中央の明るさと
   鮮明さはソフトと同じまま保たれ、中心から離れるほど滑らかにぼかしが
   強まって明るさも落ちる（LINE Camera「デリシャス」により忠実な効き方）。
   ぼかしは中心から少し離れた所からなだらかに始まり、四辺で約半分、
   四隅で大半がぼかし画像に置き換わる。減光は四辺で約14%、四隅でも
   約22%までに抑え、黒い縁取りにはならない */
const DELICIOUS_STRONG_ADJ = Object.assign({}, DELICIOUS_ADJ, {
  deliBlur:75, deliBlurRange:70,
  deliVignette:80, deliVignetteRange:75
});

/* ============ 2. 補助関数 ============ */
const clamp=(v,a,b)=>v<a?a:(v>b?b:v);
const clamp255=(v)=>v<0?0:(v>255?255:v);
function mkCanvas(w,h){ const c=document.createElement('canvas'); c.width=Math.max(1,Math.round(w)); c.height=Math.max(1,Math.round(h)); return c; }

/* ============ 3. 色補正パイプライン ============ */
/* ============ 色補正パイプライン ============ */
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
          const xx=k<0?0:k;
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
          const yy=k<0?0:k;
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
        const xx=k<0?0:k;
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
        const yy=k<0?0:k;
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
  return bx.getImageData(0,0,src.width,src.height).data;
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

  /* 紙目抑制：紙の凹凸・繊維による「細かな明暗」だけを穏やかにする。
     【ぼかし最小化の方針（今回の見直し）】水彩で「ぼやける」という指摘を受け、
     ぼかし量そのものを大幅に減らした。以前は中くらいの値でも強く効く
     カーブ（0.6乗）と大きな下地半径、高い上限（0.97）で、紙目だけでなく
     水彩の滲み・重なり・顔料の粒まで平らにしてしまい、全体が眠く見えた。
     今回は：
     ・効きのカーブを 1.2乗×0.78 に変え、低〜中程度の値ではごく弱く、
       100でも上限を約0.48に抑える（以前の約半分）。
     ・下地の半径を小さくし（細かい帯域 2〜3px、中くらい 3〜7px）、
       影響が輪郭の向こう側まで広がらないようにする。
     ・中くらいの帯域（塗りの濃淡と重なりやすい）は上限をさらに下げ、
       白い紙面のごく浅い凹凸にだけ薄く働かせる。
     ・判別（ずれ dev／まとまり devB／紙らしさ）は従来どおり使い、
       線・輪郭・色の変化がある所は守る。抑えるのは主に明暗成分で、
       色成分はほぼ残すので、水彩の色の重なりや滲みの色変化は残る。
     プリセット側の初期値も下げた（ナチュラル55→28）ので、
     デフォルトでは「紙目を少しだけ落ち着かせる」程度にしか働かない。
     紙目を強く消したいときだけ、利用者が自分で値を上げる。 */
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
  const deliciousK=clamp((adj.delicious||0)/100,0,1); // デリシャス風の色域別補正＋局所コントラストの強さ（デリシャス風のみ）
  /* デリシャス風の独立調整。どれも0で無効なので、他のプリセットや
     手動調整だけのときは今までとまったく同じ結果になる */
  const yellowK=clamp((adj.deliYellow||0)/100,0,1);        // 黄色味
  const deliSharpK=clamp((adj.deliSharp||0)/100,0,1);      // 中央のシャープネス
  const deliBlurK=clamp((adj.deliBlur||0)/100,0,1);        // 周辺ぼかしの強さ
  const deliBlurRangeK=clamp((adj.deliBlurRange||0)/100,0,1);   // 周辺ぼかしの範囲
  const deliVigK=clamp((adj.deliVignette||0)/100,0,1);     // 周辺減光の強さ
  const deliVigRangeK=clamp((adj.deliVignetteRange||0)/100,0,1); // 周辺減光の範囲
  const smoothstep=(a,b,x)=>{ const t=clamp((x-a)/(b-a),0,1); return t*t*(3-2*t); };
  /* 中心からの距離（楕円形に正規化）：中心で0、四辺の中央で1、四隅で約1.41。
     周辺ぼかし・周辺減光・中央シャープネスの効き方を、この距離で
     なだらかに変えるために使う。四隅だけでなく四辺にも自然にかかる */
  let distArr=null;
  const getDist=()=>{
    if(distArr) return distArr;
    distArr=new Float32Array(n);
    const cx=w/2, cy=h/2;
    for(let y=0;y<h;y++){
      const ny=(y-cy)/Math.max(1,cy), row=y*w;
      for(let x=0;x<w;x++){
        const nx=(x-cx)/Math.max(1,cx);
        distArr[row+x]=Math.sqrt(nx*nx+ny*ny);
      }
    }
    return distArr;
  };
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
       ・色域別：青緑（150〜205°）とピンク（295〜350°）は適度に鮮やかにし、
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
    /* デリシャス風の色域別補正＋黄色味。
       参考画像と原画の実測で分かった「紙が白く明るい・色が鮮やかで
       黄色寄りに温かい」を、一律の明るさ・彩度上げではなく
       明度・彩度・色相ごとに分けて作る：
       ・トーン：中間調をなだらかに持ち上げ、紙にあたる明るい部分は
         さらに白へ寄せる。ただし真っ白に近い所では効きを弱める
         （ソフトショルダー）ので、紙目や方眼の線まで白く潰れない。
         深い影（描線）もほとんど動かさず、線の濃さは残す。
         青・青緑は少しだけ明るくして、雪の結晶のような水色が
         沈まないようにする。
       ・鮮やかさ：くすんだ色ほど持ち上げる自然な彩度を土台に、
         赤・橙・黄などの暖色を中心に少し強め、緑も適度に上げる。
         青紫は控えめにして、ミントや水色が毒々しくならないようにする。
         淡い色と明るい肌色は持ち上げを弱めて守る。
       ・黄色味（deliYellow）：赤を単純に強めるのではなく、黄色方向へ寄せる。
         橙・茶色の色相を黄色側へ回して黄土色寄りにし（赤そのものは
         動かさない）、RとGをそろえて持ち上げて青だけを引くので、
         赤みではなく黄色みとして出る。紙の白へのクリーム色は、
         この後の「紙を白く」の後で別に薄く足す。
       黄色味スライダーだけを上げたときもこの処理が働くよう、
       delicious が0でも yellowK>0 なら入る（トーン・彩度の項は
       deliciousK に比例するので、その場合は色相と黄色みだけがかかる）。 */
    if(deliciousK>0 || yellowK>0){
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
      // トーン：中間調の持ち上げ＋紙の白への寄せ（白に近いほど弱める）
      const bd=(Lh-0.55)/0.34, bd2=bd*bd;
      const bell=1/(1+bd2+bd2*bd2*0.6);
      const high=smoothstep(0.60,0.90,Lh)*clamp((1-Lh)/0.12,0,1);
      let Ln=clamp(Lh + deliciousK*(0.038*bell + 0.055*high), 0, 1);
      // 青・青緑は少しだけ明るく（水色が沈まないように）
      const blueBell=smoothstep(185,215,Hh)*(1-smoothstep(240,270,Hh));
      Ln=clamp(Ln + deliciousK*0.035*blueBell*(1-Lh), 0, 1);
      // 鮮やかさ：くすみほど上げ、暖色を中心に、淡い色と肌色は守る
      const paleG=0.35+0.65*clamp(Sh/0.28,0,1);
      const skinG=(Hh>=8&&Hh<=48&&Lh>0.55&&Lh<0.90)?0.65:1;
      let satMul=1+deliciousK*0.30*(1-clamp(Sh,0,1))*paleG*skinG;
      if(Hh<70||Hh>330) satMul*=1+deliciousK*0.20;       // 赤・橙・黄・ピンク
      else if(Hh>=70&&Hh<170) satMul*=1+deliciousK*0.08; // 黄緑・緑・青緑
      if(Hh>=170&&Hh<265) satMul*=1+deliciousK*0.09;     // 青緑・青は少しだけ
      if(Hh>=345||Hh<=6) satMul*=1+deliciousK*0.15;      // 赤そのものは純度を上げる
      const Sn=clamp(Sh*satMul,0,1);
      /* 色相：黄色味で橙・茶色を黄色側へ回す（茶色→黄土色）。
         赤（0°付近）とピンク・マゼンタは動かさず、黄〜黄緑では弱めるので、
         全体が黄色く濁らない。青はわずかに青緑寄りへ */
      let Hn=Hh;
      if(yellowK>0 && Hh<=330){
        const hueBell=smoothstep(2,26,Hh)*(1-smoothstep(38,70,Hh)*0.35)*(1-smoothstep(48,78,Hh)*0.75);
        Hn=(Hh + yellowK*12.5*hueBell)%360;
      }
      if(deliciousK>0) Hn=(Hn - deliciousK*5*blueBell+360)%360;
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
      /* 黄色みは彩色部分の中間調にだけ足す。Rだけを上げる赤寄せではなく、
         RとGをそろえて上げて青を引くので、黄色方向の色温度になる */
      const cw=clamp(Sn*2.2,0,1)*clamp(1.15-Math.abs(Ln-0.48)*1.5,0.25,1);
      if(cw>0){
        r*=1+(deliciousK*0.010+yellowK*0.030)*cw;
        g*=1+(deliciousK*0.006+yellowK*0.032)*cw;
        b*=1-(deliciousK*0.014+yellowK*0.058)*cw;
      }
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
    /* 黄色味のクリーム色：明るく色の薄い所（紙の白）にだけ、
       RとGをほぼそろえたまま青をわずかに引いて、ほんのりクリーム色を帯びさせる。
       「紙を白く」で色みを抜いた後に足すので、白さは保ったまま黄色みだけが残る。
       色のある部分や暗い部分にはかからないので、全体が黄色く濁らない */
    if(yellowK>0){
      const mx2=Math.max(r,g,b), mn2=Math.min(r,g,b);
      const sat2=mx2>1?(mx2-mn2)/mx2:0;
      const Lv=(0.2126*r+0.7152*g+0.0722*b)/255;
      const pw=smoothstep(0.70,0.92,Lv)*clamp(1-sat2*3.2,0,1);
      if(pw>0){
        r*=1+0.006*yellowK*pw;
        g*=1+0.005*yellowK*pw;
        b*=1-0.022*yellowK*pw;
      }
    }
    d[o]=clamp255(r); d[o+1]=clamp255(g); d[o+2]=clamp255(b);
  }
  wx.putImageData(imgData,0,0);

  /* デリシャス風の局所コントラスト（クリアリティ）：
     参考画像の「輪郭がシャープでモチーフがくっきり立つ」感じは、
     細かいシャープだけでは出ないので、少し大きめの半径で見た
     まわりとの明暗差（モチーフの形の段差）だけを穏やかに強める。
     効きは中心ほど強く、周辺へ向かってなだらかに弱める
     （参考画像でも鮮明さは中心で最も高く、四隅では元の絵より柔らかい）。
     紙目のような小さな明暗差ではゲートを閉じてざらつかせず、
     白い紙や深い影では効きを弱めて白い縁取り（ハロ）を出にくくし、
     強い段差ほど頭打ちにして、にじみの境目を硬くしすぎない */
  if(deliciousK>0){
    const before=wx.getImageData(0,0,w,h);
    const radius=clamp(Math.round(Math.max(w,h)/160),3,10);
    const blurredF=boxBlurWide(before, radius);
    const cd=before.data;
    const amt=deliciousK*0.44;
    const dist=getDist();
    const T=20; // 強い段差ほど効きを頭打ちにする上限
    for(let i=0,j=0,p=0;i<cd.length;i+=4,j+=3,p++){
      const lumDiff=0.2126*(cd[i]-blurredF[j])+0.7152*(cd[i+1]-blurredF[j+1])+0.0722*(cd[i+2]-blurredF[j+2]);
      const gate=clamp((Math.abs(lumDiff)-6)/26,0,1);
      if(gate<=0) continue;
      const g2=gate*gate*(3-2*gate);
      const L=(0.2126*cd[i]+0.7152*cd[i+1]+0.0722*cd[i+2])/255;
      const wgt=clamp(1.15-Math.abs(L-0.5)*1.1,0.35,1);
      const centerW=1-smoothstep(0.30,1.05,dist[p]);
      const amtHere=amt*(0.50+0.95*centerW);
      for(let ch=0;ch<3;ch++){
        let e=(cd[i+ch]-blurredF[j+ch])*amtHere*g2*wgt;
        e=e/(1+Math.abs(e)/T);
        cd[i+ch]=clamp255(cd[i+ch]+e);
      }
    }
    wx.putImageData(before,0,0);
  }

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

  /* 中央のシャープネス（deliSharp）：中心ほど強く、周辺へ向かって
     なだらかに弱まるアンシャープマスク。少し大きめの半径で見るので
     モチーフの輪郭や細部が立ち、紙目のような小さな明暗差では
     ゲートを閉じてざらつかせない。強い輪郭ほど頭打ちにして
     白い縁取り（ハロ）を出にくくする */
  if(deliSharpK>0){
    const before=wx.getImageData(0,0,w,h);
    const radius=clamp(Math.round(Math.max(w,h)/300),2,6);
    const blurredF=boxBlurWide(before, radius);
    const cd=before.data;
    const amt=deliSharpK*1.45;
    const dist=getDist();
    const T=36;
    for(let i=0,j=0,p=0;i<cd.length;i+=4,j+=3,p++){
      const centerW=1-smoothstep(0.25,0.95,dist[p]);
      if(centerW<=0.01) continue;
      const lumDiff=0.2126*(cd[i]-blurredF[j])+0.7152*(cd[i+1]-blurredF[j+1])+0.0722*(cd[i+2]-blurredF[j+2]);
      const gate=clamp((Math.abs(lumDiff)-5)/22,0,1);
      if(gate<=0) continue;
      const g2=gate*gate*(3-2*gate);
      for(let ch=0;ch<3;ch++){
        let e=(cd[i+ch]-blurredF[j+ch])*amt*g2*centerW;
        e=e/(1+Math.abs(e)/T);
        cd[i+ch]=clamp255(cd[i+ch]+e);
      }
    }
    wx.putImageData(before,0,0);
  }

  /* 周辺ぼかし＋周辺減光（ビネット）：中心からの距離に応じて効きを変える仕上げ。
     ・周辺ぼかし：中くらい・強い、2段階のぼかし画像を、距離で決まる
       滑らかなグラデーションで混ぜる。中心は鮮明なまま、離れるほど
       徐々にぼけ、四隅だけでなく四辺にも自然にかかる。境界が目立たないよう、
       混ぜる量は smoothstep でなだらかに増やす。
     ・周辺減光：中心を明るく保ち、外側へ向かって緩やかに暗くする。
       黒い縁取りにならないよう、減光量も距離でなだらかに増やす。
     強さと範囲はそれぞれ独立したスライダーで調整できる */
  if(deliBlurK>0 || deliVigK>0){
    const maxDim=Math.max(w,h);
    let blurMed=null, blurStrong=null;
    if(deliBlurK>0){
      blurMed=blurredCopyData(work, Math.max(40,Math.round(maxDim*(0.30-0.16*deliBlurK))));
      blurStrong=blurredCopyData(work, Math.max(20,Math.round(maxDim*(0.13-0.08*deliBlurK))));
    }
    const blurStart=1.05-deliBlurRangeK*0.62;  // 範囲が大きいほど中心寄りからぼかす
    const vigStart=0.95-deliVigRangeK*0.90;    // 範囲が大きいほど中心寄りから暗くする
    const before=wx.getImageData(0,0,w,h);
    const cd=before.data;
    const dist=getDist();
    for(let i=0,p=0;i<cd.length;i+=4,p++){
      const dd=dist[p];
      let r=cd[i], g=cd[i+1], b=cd[i+2];
      if(blurMed){
        const m1=smoothstep(blurStart,blurStart+0.55,dd)*(0.25+0.55*deliBlurK);
        if(m1>0){
          r+=(blurMed[i]-r)*m1; g+=(blurMed[i+1]-g)*m1; b+=(blurMed[i+2]-b)*m1;
        }
        const m2=smoothstep(blurStart+0.30,1.38,dd)*(0.10+0.65*deliBlurK);
        if(m2>0){
          r+=(blurStrong[i]-r)*m2; g+=(blurStrong[i+1]-g)*m2; b+=(blurStrong[i+2]-b)*m2;
        }
      }
      if(deliVigK>0){
        const s=smoothstep(vigStart,1.42,dd);
        if(s>0){
          const factor=1-deliVigK*0.27*Math.pow(s,1.15);
          r*=factor; g*=factor; b*=factor;
        }
      }
      cd[i]=clamp255(r); cd[i+1]=clamp255(g); cd[i+2]=clamp255(b);
    }
    wx.putImageData(before,0,0);
  }
  return work;
}

/* ============ 4. ワンタップ・プリセット一覧 ============ */
const PRESETS=[
  { name:'ナチュラル補正', desc:'モーニング風に自然に', adj:NATURAL_ADJ },
  { name:'線画はっきり', desc:'投稿でも見やすく', adj:{bright:8,contrast:20,sat:8,temp:4,paper:42,shadow:28,lift:10,line:36,sharp:26,denoise:5,paperTex:15} },
  { name:'コピック向け', desc:'発色を少し整える', adj:{bright:8,contrast:12,sat:12,temp:6,paper:35,shadow:30,lift:8,line:12,sharp:15,denoise:4,paperTex:12} },
  { name:'ふんわり明るめ', desc:'やさしく明るく見せる', adj:{bright:18,contrast:-6,sat:2,temp:7,paper:38,shadow:30,lift:22,line:0,sharp:6,denoise:5,paperTex:18} },
  { name:'デリシャス（ソフト）', desc:'全体をきれいに', adj:DELICIOUS_ADJ },
  { name:'デリシャス（強）', desc:'中央にフォーカス', adj:DELICIOUS_STRONG_ADJ },
];

/* ============================================================
 * 使用例（移植用に追加。アプリ原文にはない）
 * ============================================================
 * プリセットは DEFAULT_ADJ と重ねて使う（DELICIOUS_ADJ には
 * wbR / wbG / wbB などが入っていないため、そのまま渡さないこと）。
 * アプリ本体でも、プリセット適用時は
 *   state.adj = Object.assign({}, DEFAULT_ADJ, p.adj);
 * としている。
 *
 *   const adjSoft   = Object.assign({}, DEFAULT_ADJ, DELICIOUS_ADJ);
 *   const adjStrong = Object.assign({}, DEFAULT_ADJ, DELICIOUS_STRONG_ADJ);
 *   const outSoft   = applyAdjustments(sourceCanvas, adjSoft);
 *   const outStrong = applyAdjustments(sourceCanvas, adjStrong);
 *
 * 解像度について: プレビューは長辺1600pxまで縮小した画像に、
 * 書き出しは選択した大きさ（既定は長辺1600px、最大4200px）に
 * 対して applyAdjustments を適用する。ぼかし半径などの一部は
 * 画像の長辺 maxDim から決まるため、同じ設定値でも適用する
 * 解像度が変われば仕上がりはわずかに変わる（設計書参照）。
 */

