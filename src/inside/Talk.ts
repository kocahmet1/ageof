// What people say. Short, everyday Turkish; no two visits hear quite the same.
import type { PlaceKind } from '../town/Places';

export const TALK: Record<string, readonly string[]> = {
  oyun: ['Okey!', 'Taş çekmedin daha.', 'Sıra sende.', 'Bu sefer biter.', 'Yine mi sen?', 'Dur bakalım, acele etme.', 'Elim çok kötü ya.', 'Bir taş kaldı!', 'Çift gidiyorum.', 'Hadi oyna artık.', 'Hesap sizden bugün.', 'Gösterge neydi?', 'Kaç oldu skor?', 'Ustaya bak ustaya!', 'Şansa bak ya!'],
  sohbet: ['Hava da soğudu ha.', 'Tarlaya baktın mı?', 'Mazot yine zamlanmış.', 'Çocuk nasıl, iyi mi?', 'Akşam maç var.', 'Belediye yolu yapacakmış.', 'Eskiden böyle değildi.', 'Selam söyle babana.', 'Buğday iyiydi bu sene.', 'Kahvenin tadı yok.', 'Ben sana dedim zaten.', 'Yarın pazara iniyorum.', 'Emekli maaşı yattı mı?', 'Doğru diyorsun.', 'Sorma ya, sorma.', 'Düğün ne zaman?'],
  aile: ['Üstünü kirletme.', 'Çayın soğudu.', 'Ne güzel burası.', 'Biraz daha oturalım.', 'Yemeğini bitir önce.', 'Fotoğraf çekelim mi?'],
  aile_c: ['Anne, dondurma alalım mı?', 'Kedi geldi, bak!', 'Ben doydum.', 'Parka gidelim mi?', 'Bir gazoz daha!'],
  genc: ['Sınav nasıl geçti?', 'Dün diziyi izledin mi?', 'Bir kahve daha mı?', 'Çok güldüm ya!', 'İş görüşmesi pazartesi.', 'Bu pastaya bayılıyorum.', 'Hafta sonu ne yapıyoruz?', 'Şarjın var mı?', 'Gerçekten mi?', 'Bak bunu dinle.', 'Projeyi bitirdim sonunda.'],
  esnaf: ['İşler nasıl?', 'Hayırlı işler!', 'Allah bereket versin.', 'Veresiye defteri kabardı.', 'Mal geldi mi?', 'Bugün kalabalık.'],
  pazar: ['Domates kaça?', 'Biraz indirim yap.', 'Bunlar taze mi?', 'Poşetler doldu.', 'Bir kilo daha koy.', 'Ne kalabalık bugün!', 'Köy yumurtası var mı?', 'Akşam ucuzlar.'],
  mac: ['Güzel şut!', 'Hadi koçum!', 'Faul değil mi o?', 'Topu bekletme!', 'Çok iyiydi!', 'Pas versene be!', 'Kaç kaç oldu?', 'Bizim zamanımızda...'],
  oyuncu: ['Pas ver, pas!', 'Boştayım!', 'Savunmaya dön!', 'Yoruldum ya.', 'Son atan alır!', 'Güzel pas!', 'Adamını tut!', 'Bende bende!', 'Faul!'],
  ev: ['Çay koyayım mı?', 'Ödevini yaptın mı?', 'Kumandayı gördün mü?', 'Sesi biraz kısar mısın?', 'Yemek birazdan hazır.', 'Annem aradı bugün.', 'Oyuncaklarını topla.', 'Yarın misafir gelecek.', 'Ne izliyoruz?', 'Üşümüyorsun değil mi?', 'Pencereyi kapat.', 'Bu bölümü izlemiştik.'],
  ev_c: ['Bu bölümü izlemiştik.', 'Kumanda bende!', 'Anne, acıktım.', 'Bak ne çizdim!', 'Ödevim bitti!', 'Biraz daha izleyeyim mi?', 'O benim arabam!'],
};
export const SELLERS = ['Domates, domates!', 'Taze bunlar, taze!', 'Gel abla gel!', 'Buyur abi, ne lazım?', 'Bal gibi bal!', 'Köyden geldi bunlar!', 'İki kilo al, üç kilo öde değil!', 'Seç beğen al!', 'Son kasalar!', 'Tadına bak, beğenmezsen alma!'];
export const HOME_WELCOME = ['Hoş geldin!', 'Geldin mi canım?', 'Hoş geldin, yoruldun mu?', 'Aa, bugün erkencisin!'];
export const CHILD_WELCOME = ['Baba geldi!', 'Babaaa!', 'Baba, bana ne aldın?', 'Baba bak ne yaptım!', 'Hoş geldin baba!'];
export const ELDER_WELCOME = ['Hoş geldin evladım.', 'Gel otur, dinlen biraz.', 'Kolay gelsin oğlum.'];
export const GUEST_WELCOME = ['Hoş geldiniz, buyurun.', 'Aa, buyur buyur, içeri geç.', 'Hoş geldin komşu!'];
export const WELCOME: Record<PlaceKind, readonly string[]> = {
  ev: HOME_WELCOME, kahve: ['Hoş geldin!', 'Buyur, geç otur.', 'Selamünaleyküm, hoş geldin.', 'Ooo, kimler gelmiş!'], kafe: ['Hoş geldiniz!', 'Merhaba, buyurun.'], bakkal: ['Hoş geldin, buyur.', 'Buyur abi, ne vereyim?'],
  firin: ['Buyur, ekmek sıcak.', 'Hoş geldin, kaç tane?'], manav: ['Buyur abi, taze geldi.', 'Hoş geldin, seç seç al.'], bahce: ['Hoş geldiniz, buyurun.', 'Buyur, boş masa var.'], pazar: ['Buyur abi!', 'Gel gel, taze bunlar!'], saha: ['Gelsene, bir kişi eksik!', 'Selam!'], halisaha: ['Abi oynar mısın?', 'Selam, hoş geldin!'],
};
/** He speaks to somebody: a question and an answer. */
export const CHATS: Record<string, ReadonlyArray<readonly [string, string]>> = {
  kahve: [['Selamünaleyküm.', 'Aleykümselam, gel otur.'], ['Kim kazanıyor?', 'Kim olacak, ben!'], ['Nasılsın, iyi misin?', 'İyiyiz çok şükür, sen nasılsın?'], ['Akşam maç kaçta?', 'Dokuzda, burada izleriz.'], ['İşler nasıl gidiyor?', 'Yuvarlanıp gidiyoruz işte.']],
  kafe: [['Merhaba, burası boş mu?', 'Tabii, buyurun.'], ['Ne okuyorsun?', 'Sınava çalışıyorum ya.'], ['Kahvesi güzel mi buranın?', 'Çok güzel, tatlısını da dene.']],
  dukkan: [['Kolay gelsin.', 'Sağ ol, hoş geldin.'], ['Zam mı geldi yine?', 'Hiç sorma, her gün geliyor.'], ['Taze mi bunlar?', 'Bu sabah geldi, mis gibi.']],
  musteri: [['Merhaba, nasılsınız?', 'İyiyim, sağ olun.'], ['Sıra sizde miydi?', 'Buyurun, ben bakıyorum.'], ['Hangisi daha iyi?', 'Ben hep bunu alırım.']],
  pazar: [['Kaça bunlar?', 'Sana ucuza veririm.'], ['Bir kilo alayım.', 'Hemen, en iyilerinden seçiyorum.'], ['Bereketli olsun.', 'Sağ ol abi, yine bekleriz.']],
  es: [['Bugün nasıldı?', 'Aynı işte, sen anlat.'], ['Bir şey lazım mı?', 'Ekmek kalmadı, alır mısın?'], ['Çok yoruldum bugün.', 'Otur, çay koyuyorum.'], ['Mis gibi kokuyor!', 'Sevdiğin yemeği yaptım.'], ['Çocuklar uslu durdu mu?', 'Eh işte, bildiğin gibi.']],
  cocuk: [['Ne yapıyorsun bakayım?', 'Kule yapıyorum, bak!'], ['Ödev bitti mi?', 'Bitiyor baba, az kaldı.'], ['Okul nasıldı?', 'Beden dersinde iki gol attım!'], ['Sarıl bakayım babana.', 'Seni çok seviyorum baba!'], ['Parka gidelim mi?', 'Evet! Hemen ayakkabımı giyiyorum!']],
  yasli: [['Nasılsın, iyi misin?', 'İyiyim evladım, dizlerim biraz ağrıyor.'], ['Bir isteğin var mı?', 'Sağ ol yavrum, bir çayını içerim.']],
  misafir: [['Kolay gelsin.', 'Sağ ol komşu, otur bir çay iç.'], ['Rahatsız etmiyorum ya?', 'Olur mu öyle şey, buyur.']],
  saha: [['Ben de oynayabilir miyim?', 'Tabii, geç bizim takıma!'], ['Kaç kaç?', 'Biz öndeyiz!'], ['Güzel atıyorsun.', 'Her akşam buradayız.']],
};
/** Orders that a click gives inside. */
export const THANKS = ['Eline sağlık.', 'Sağ ol.', 'Teşekkürler!', 'Bereket versin.'];
