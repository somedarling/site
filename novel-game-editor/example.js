'use strict';

function novelExample() {
 const {create,chapter,scene,page,id}=Novel;
  const work = create('雨あがりの駅');
  const opening = work.chapters[0];
  opening.name = '第1章　雨あがり';
  const platform = opening.scenes[0]; platform.name = '無人駅のホーム';
  const bench = scene('待合室');
  const ending = chapter('第2章　帰り道');
  const road = ending.scenes[0]; road.name = '駅前の道'; road.exit = {type:'end'};
  opening.scenes.push(bench);
  work.chapters.push(ending);
  platform.pages = [
   page('雨が上がると、無人駅の屋根から落ちる音が、ひとつずつ少なくなった。\n\n線路の向こうに、ようやく薄い光が見えはじめた。'),
   {...page('次の汽車まで、まだ間に合うかな。'),speaker:'凪'},
   {...page('改札の横には、古い待合室があった。\n｜時刻表《じこくひょう》を見に行こうか、それとも駅を出ようか。'),choices:[
    {id:id(),text:'待合室をのぞく',target:bench.id},{id:id(),text:'駅前の道に出る',target:road.id}
   ]}
  ];
  bench.pages = [page('窓際に、一輪の白い花が置いてあった。誰かがここで、同じ雨を待っていたのだろう。')];
  road.pages = [page('駅前の水たまりに、ちぎれた雲が映っている。\n\n凪は傘を閉じたまま、ゆっくり歩きはじめた。')];
  return work;
 }
