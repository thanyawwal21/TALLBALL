import { SFX } from '../game/audio';

interface InstructionsModalProps {
  open: boolean;
  onClose: () => void;
}

export function InstructionsModal({ open, onClose }: InstructionsModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#040812]/88 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          SFX.unlock();
          SFX.play('click');
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[680px] max-h-[86vh] overflow-y-auto rounded-3xl border border-white/15 bg-[#0e1730] p-5 shadow-2xl scroll-y-touch">
        <div className="mb-3 flex items-center justify-between border-b border-white/15 pb-3">
          <h2 className="m-0 text-xl font-black text-cyan-400">📖 تعليمات وقوانين TALL BALL 2 VS 2</h2>
          <button
            type="button"
            onClick={() => {
              SFX.unlock();
              SFX.play('click');
              onClose();
            }}
            className="rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-white/20 cursor-pointer"
          >
            ✕ إغلاق
          </button>
        </div>

        <ul className="m-0 space-y-2.5 pr-5 text-sm leading-7 text-slate-200 list-disc">
          <li>
            <span className="ml-1.5 rounded-lg bg-cyan-400/15 px-2 py-0.5 text-xs font-extrabold text-cyan-300">
              فكرة اللعبة (2 ضد 2)
            </span>
            ملعب مضاعف المساحة (3760 بكسل) مقسوم بشبكة في المنتصف، يلعب فيه فريقان: لاعبان في كل نصف ملعب مع كاميرا ذكية أو كاملة!
          </li>
          <li>
            <span className="ml-1.5 rounded-lg bg-cyan-400/15 px-2 py-0.5 text-xs font-extrabold text-cyan-300">
              تجميع الفِرق والأونلاين
            </span>
            يدعم اللعب فردياً (أنت + رفيق آلي ضد 2 كمبيوتر)، أو عبر PeerJS المستقر من 2 إلى 4 لاعبين حقيقيين مع تبديل الفِرق قبل المباراة وتغيير الأحذية.
          </li>
          <li>
            <span className="ml-1.5 rounded-lg bg-cyan-400/15 px-2 py-0.5 text-xs font-extrabold text-cyan-300">
              قانون النقطة
            </span>
            إذا لمست الكرة نصف ملعب الفريق <strong>مرتين متتاليتين مباشرتين</strong> يخسر النقطة. لمس <strong>الشبكة أو الحوائط</strong> بعد اللمسة الأولى يمنح فرصة لمسة أرض واحدة إضافية فقط.
          </li>
          <li>
            <span className="ml-1.5 rounded-lg bg-cyan-400/15 px-2 py-0.5 text-xs font-extrabold text-cyan-300">
              الفوز والتمديد
            </span>
            أول فريق يصل إلى <strong>8 نقاط</strong> يفوز. عند التعادل <strong>7 - 7</strong> يمتد الحسم تلقائياً إلى <strong>9 نقاط</strong>.
          </li>
          <li>
            <span className="ml-1.5 rounded-lg bg-cyan-400/15 px-2 py-0.5 text-xs font-extrabold text-cyan-300">
              التحكم والكاميرا
            </span>
            الأسهم أو A/D للحركة، القفز W/Space/السهم الأعلى، الشووت Enter/F/J (أو أزرار اللمس). زر <strong>🎥 ذكي / كامل</strong> بأعلى الشاشة يبدل بين تتبع الكرة والملعب بالكامل.
          </li>
          <li>
            <span className="ml-1.5 rounded-lg bg-cyan-400/15 px-2 py-0.5 text-xs font-extrabold text-cyan-300">
              الكروت الخارقة (لفّتان لكل لاعب)
            </span>
            تمنحك العجلة <strong>قوتين</strong> (مجموع <strong>4 كروت</strong> لكل فريق)، تُفعّل أسفل الشاشة أو بأرقام <strong>1 و 2</strong>:
            <div className="mt-1.5 grid grid-cols-1 gap-1 pr-2 text-xs text-slate-300 sm:grid-cols-2">
              <div>• <strong>🧱 رفع الشبكة (3ث):</strong> حاجز مرتفع يصد كرة الخصم.</div>
              <div>• <strong>⚡ سرعة البرق (3ث):</strong> يسرّع حركة حذائك.</div>
              <div>• <strong>👻 إخفاء الكرة (3ث):</strong> يخفي الكرة على الفريق الخصم.</div>
              <div>• <strong>⚽ انقسام الكرة (3ث):</strong> كرتان معاً في الملعب.</div>
              <div>• <strong>🔥 شووت صاروخي (مرة):</strong> تسديدة خارقة مضاعفة.</div>
              <div>• <strong>🚀 قفزة عملاقة (مرة):</strong> قفزة أعلى للضرب الساحق.</div>
              <div>• <strong>❄️ إبطاء الكرة (3ث):</strong> يبطئ الكرة بنصف ملعبك.</div>
              <div>• <strong>☄️ سقوط سريع (3ث):</strong> هبوط سريع في نصف ملعب الخصم.</div>
            </div>
          </li>
        </ul>
      </div>
    </div>
  );
}
