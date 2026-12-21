import { X } from 'lucide-react';
import { SFX } from '../game/audio';

interface InstructionsModalProps {
  open: boolean;
  onClose: () => void;
}

export function InstructionsModal({ open, onClose }: InstructionsModalProps) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          SFX.play('click');
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[640px] max-h-[86vh] scroll-y-touch rounded-3xl border border-white/15 bg-[#0e1730] p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-3">
          <h2 className="m-0 text-xl font-black text-cyan-300">📖 تعليمات وقوانين TALL BALL</h2>
          <button
            type="button"
            onClick={() => {
              SFX.play('click');
              onClose();
            }}
            className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20 cursor-pointer"
          >
            <X className="h-4 w-4" />
            إغلاق
          </button>
        </div>

        <ul className="m-0 space-y-2.5 pr-4 text-sm leading-relaxed text-slate-200 list-disc">
          <li>
            <strong className="text-cyan-300">فكرة اللعبة:</strong> دمج بين أسلوب هيد بول ولعبة البادل؛ ملعب طويل مقسوم بشبكة في المنتصف، وتلعب بحذاء كرة قدم واقعي في ملاعب عشب أو خشب لامع أو شوارع.
          </li>
          <li>
            <strong className="text-cyan-300">قانون النقطة:</strong> إذا لمست الكرة نصف ملعب اللاعب <strong>مرتين متتاليتين مباشرتين</strong> يخسر النقطة فوراً. وإذا لمست الكرة <strong>الشبكة أو الحوائط</strong> بعد اللمسة الأولى، يأخذ اللاعب <strong>فرصة لمسة أرض واحدة إضافية فقط</strong> دون خسارة النقطة. وإذا قذف الكرة <strong>ولمست أرضية نصف ملعب الخصم</strong> يبدأ العد من جديد!
          </li>
          <li>
            <strong className="text-cyan-300">سرعة ومرونة الكرة:</strong> تتوفر 3 سرعات متوازنة (بطيء / متوسط / سريع) مع مرونة عالية عند ارتطامها بالزجاج والأحذية وارتداد معتدل عن الأرض.
          </li>
          <li>
            <strong className="text-cyan-300">الفوز والتمديد:</strong> أول لاعب يصل إلى <strong>8 نقاط</strong> يفوز. عند التعادل <strong>7 - 7</strong> يمتد الحسم تلقائياً إلى <strong>9 نقاط</strong>.
          </li>
          <li>
            <strong className="text-cyan-300">التحكم المتعدد:</strong> الأسهم أو A/D للحركة، القفز W/Space/السهم الأعلى، والشووت Enter/F/J (أو أزرار اللمس المتعدد).
          </li>
          <li>
            <strong className="text-cyan-300">شووت باك:</strong> إذا كانت الكرة خلف كعب الحذاء، اضغط الشووت مع زر الاتجاه نحو ملعب الخصم لضربها من فوقك إلى ملعب المنافس!
          </li>
          <li>
            <strong className="text-cyan-300">الكروت الخارقة (3 كروت):</strong> تمنحك العجلة 3 كروت قبل المباراة وتظهر أزرارها أسفل الشاشة (أو بأرقام 1 و2 و3):
            <div className="mt-1.5 grid grid-cols-1 sm:grid-cols-2 gap-1 text-xs text-slate-300">
              <span>• <strong>🧱 رفع الشبكة (3ث):</strong> حاجز مرتفع يصد الكرة.</span>
              <span>• <strong>⚡ سرعة البرق (3ث):</strong> يسرّع حركتك.</span>
              <span>• <strong>👻 إخفاء الكرة (3ث):</strong> يخفيها على الخصم.</span>
              <span>• <strong>⚽ انقسام الكرة (3ث):</strong> كرتان معاً.</span>
              <span>• <strong>🔥 شووت صاروخي (مرة):</strong> تسديدة خارقة.</span>
              <span>• <strong>🚀 قفزة عملاقة (مرة):</strong> قفزة أعلى للضرب الساحق.</span>
              <span>• <strong>❄️ إبطاء الكرة (3ث):</strong> يبطئها داخل نصف ملعبك.</span>
              <span>• <strong>☄️ سقوط سريع (3ث):</strong> هبوط سريع في ملعب الخصم.</span>
            </div>
          </li>
        </ul>
      </div>
    </div>
  );
}
