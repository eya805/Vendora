import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Calculator, PackageCheck, Search, ShieldCheck, Smartphone, Truck } from 'lucide-react';

function Reveal({ children, delay = 0, className = '' }: { children: ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      node.classList.add('is-visible');
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => { if (entry.isIntersecting) { entry.target.classList.add('is-visible'); observer.unobserve(entry.target); } });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} className={`reveal ${className}`} style={delay ? { transitionDelay: `${delay}ms` } : undefined}>{children}</div>;
}

const ctaPrimary = 'inline-flex min-h-14 items-center justify-center gap-2 rounded-xl bg-primary px-7 text-lg font-bold text-white transition-colors hover:bg-primary-dark';
const ctaOutline = 'inline-flex min-h-14 items-center justify-center gap-2 rounded-xl border border-primary bg-white px-7 text-lg font-bold text-primary-dark transition-colors hover:bg-primary-soft/40';

const features = [
  { icon: PackageCheck, title: 'بضاعتك قدام عينك', text: 'كل صنف بكميته المتوفرة ووحدته — باكت، كرتونة، كيلو أو أي وحدة بتشتغل بيها. من غير دفاتر ومن غير ما تعدّ المخزن كل شوية.' },
  { icon: Truck, title: 'تكلفة الشراء كاملة', text: 'لما تشتري، بتسجّل تمن البضاعة ونقلها للمخزن، وVendora بيحسب متوسط تكلفة الوحدة الحقيقي لوحده.' },
  { icon: Calculator, title: 'مكسبك بعد التوصيل', text: 'كل بيعة بيطلع لك إجماليها وتكلفة بضاعتها واللي فاضل لك بعد ما تدفع التوصيل من جيبك. المكسب الحقيقي، مش رقم قبل المصاريف.' },
  { icon: Search, title: 'بحث سريع بالاسم', text: 'اكتب أول حروف من اسم الصنف وتوصله على طول، حتى لو أصنافك كترت.' },
  { icon: Smartphone, title: 'عربي بسيط، من الموبايل', text: 'الواجهة بالعربي وبكلام الشغل اليومي، ومصممة للموبايل الأول. تشتغل من المتصفح من غير تثبيت برامج.' },
  { icon: ShieldCheck, title: 'حسابك ونشاطك لوحدك', text: 'دخول بكلمة سر، ونشاط مستقل بقطاعه وبضاعته، وتقدر تشوف جلساتك وتنهي أي جلسة مش بتاعتك.' },
];

const steps = [
  { title: 'اعمل حسابك', text: 'اسمك وبريدك أو رقم موبايلك وكلمة سر. دقيقة واحدة.' },
  { title: 'سمّي نشاطك واختر قطاعه', text: 'تغليف مطاعم، منظفات وورقيات، أو أي نشاط تاني.' },
  { title: 'ضيف أول صنف', text: 'الاسم والوحدة بس. مفيش إعدادات معقدة قبل ما تبدأ.' },
  { title: 'سجّل شراءك وبيعك', text: 'كل حركة بتحدّث الكمية، وكل بيعة بتوريك مكسبك بعد التوصيل.' },
];

export default function HomePage() {
  return <div className="min-h-dvh bg-white">
    <header className="sticky top-0 z-40 border-b border-line/70 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1140px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link to="/" dir="ltr" className="text-xl font-bold tracking-wide text-primary">Vendora</Link>
        <nav aria-label="الصفحة الرئيسية" className="hidden items-center gap-6 font-medium text-muted md:flex">
          <a className="hover:text-primary" href="#example">مثال بالأرقام</a>
          <a className="hover:text-primary" href="#features">بيعمل إيه؟</a>
          <a className="hover:text-primary" href="#start">تبدأ إزاي؟</a>
        </nav>
        <div className="flex items-center gap-2">
          <Link to="/login" className="inline-flex min-h-12 items-center px-3 font-bold text-primary-dark">دخول</Link>
          <Link to="/register" className="inline-flex min-h-12 items-center rounded-xl bg-primary px-5 font-bold text-white hover:bg-primary-dark">إنشاء حساب</Link>
        </div>
      </div>
    </header>

    <main>
      <section className="overflow-hidden bg-gradient-to-b from-primary-soft/50 to-white">
        <div className="mx-auto grid max-w-[1140px] items-center gap-12 px-4 pb-16 pt-12 sm:px-6 lg:grid-cols-[1.05fr_.95fr] lg:pb-24 lg:pt-20">
          <div className="rise">
            <p className="mb-4 inline-block rounded-full border border-primary/30 bg-white px-4 py-1.5 text-sm font-bold text-primary-dark">للمورّدين الصغيرين في مصر</p>
            <h1 className="text-4xl font-bold leading-[1.25] sm:text-5xl sm:leading-[1.2]">اعرف بضاعتك،<br />واعرف <span className="text-primary">مكسبك بعد التوصيل</span></h1>
            <p className="mt-5 max-w-xl text-lg leading-9 text-muted sm:text-xl sm:leading-10">
              كتير من البيعات شكلها كسبانة لحد ما تحسب نقل المخزن والتوصيل. Vendora بيسجّل أصنافك وشراءك وبيعك بلغة بسيطة، وبيوريك فاضل عندك قد إيه، وكسبت كام فعلًا في كل بيعة.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/register" className={ctaPrimary}>إنشاء حساب والبدء<ArrowLeft aria-hidden size={20} /></Link>
              <Link to="/login" className={ctaOutline}>عندي حساب</Link>
            </div>
            <p className="mt-4 text-sm text-muted">من الموبايل أو الكمبيوتر، وبالعربي من أول شاشة.</p>
          </div>

          <Reveal delay={120}>
            <div className="rounded-2xl border border-line bg-white p-6 shadow-[0_18px_50px_-24px_rgba(15,118,110,.45)]" aria-label="مثال توضيحي لبيعة">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-bold">أكواب ورق ٨ أونصة</h2>
                <span className="rounded-md bg-primary-soft px-3 py-1 text-sm font-bold text-primary-dark">مثال توضيحي</span>
              </div>
              <dl className="tabular mt-5 space-y-3 text-base">
                <div className="flex justify-between gap-4"><dt className="text-muted">اشتريت</dt><dd className="font-bold">200 باكت</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-muted">بعت</dt><dd className="font-bold">30 باكت</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-muted">فاضل في المخزن</dt><dd className="font-bold">170 باكت</dd></div>
              </dl>
              <div className="mt-5 rounded-xl bg-primary-soft/60 p-5">
                <p className="text-sm font-medium text-primary-dark">المتبقي لك من البيعة بعد التوصيل</p>
                <p className="tabular mt-1 text-4xl font-bold text-primary-dark">30 <span className="text-xl">جنيه</span></p>
                <p className="mt-2 text-sm text-muted">قبل مصاريف تشغيل النشاط. الحساب كله تحت، خطوة خطوة.</p>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <section id="example" className="mx-auto max-w-[1140px] scroll-mt-24 px-4 py-16 sm:px-6 lg:py-20">
        <Reveal>
          <h2 className="text-3xl font-bold sm:text-4xl">البيعة دي كسبت كام؟ نحسبها مع بعض</h2>
          <p className="mt-3 max-w-2xl text-lg leading-9 text-muted">مثال توضيحي بأرقام بسيطة، وهو نفس الحساب اللي Vendora بيعمله لك تلقائيًا في كل بيعة.</p>
        </Reveal>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {[
            { step: '١', title: 'الشراء', lines: [['200 باكت بـ', '4,800 جنيه'], ['نقل للمخزن', '200 جنيه'], ['الإجمالي', '5,000 جنيه']], note: 'يعني الباكت واقف عليك بـ25 جنيه، مش 24. النقل جزء من التكلفة.' },
            { step: '٢', title: 'البيع', lines: [['بعت 30 باكت × 29', '870 جنيه'], ['تكلفة البضاعة (30 × 25)', '750 جنيه'], ['مجمل الربح', '120 جنيه']], note: '120 جنيه شكله حلو… بس لسه ما حسبناش التوصيل.' },
            { step: '٣', title: 'بعد التوصيل', lines: [['مجمل الربح', '120 جنيه'], ['توصيل دفعته من جيبك', '90 جنيه'], ['اللي فاضل لك', '30 جنيه']], note: 'مكسبك الحقيقي من البيعة 30 جنيه، وفاضل عندك 170 باكت.' },
          ].map((card, i) => <Reveal key={card.title} delay={i * 110} className="h-full">
            <article className="flex h-full flex-col rounded-2xl border border-line bg-white p-6">
              <div className="mb-4 flex items-center gap-3">
                <span aria-hidden className="grid size-10 place-items-center rounded-full bg-primary text-lg font-bold text-white">{card.step}</span>
                <h3 className="text-xl font-bold">{card.title}</h3>
              </div>
              <dl className="tabular space-y-3">
                {card.lines.map(([label, value], j) => <div key={label} className={`flex justify-between gap-4 ${j === card.lines.length - 1 ? 'border-t border-line pt-3 font-bold' : ''}`}>
                  <dt className={j === card.lines.length - 1 ? '' : 'text-muted'}>{label}</dt><dd className="whitespace-nowrap font-bold">{value}</dd>
                </div>)}
              </dl>
              <p className="mt-4 leading-7 text-muted">{card.note}</p>
            </article>
          </Reveal>)}
        </div>
        <Reveal>
          <p className="mt-8 rounded-2xl bg-admin p-6 text-lg leading-9">
            الفرق بين <strong className="tabular">120</strong> و<strong className="tabular text-primary-dark">30</strong> هو الفرق بين ما تتخيله مكسبًا وما يفضل في جيبك فعلًا. عشان كده Vendora بيحسب التوصيل في كل بيعة، مش في آخر الشهر.
          </p>
        </Reveal>
      </section>

      <section id="features" className="scroll-mt-24 border-y border-line/70 bg-admin/60">
        <div className="mx-auto max-w-[1140px] px-4 py-16 sm:px-6 lg:py-20">
          <Reveal>
            <h2 className="text-3xl font-bold sm:text-4xl">بيعمل إيه بالظبط؟</h2>
            <p className="mt-3 max-w-2xl text-lg leading-9 text-muted">اللي موجود في المنتج دلوقتي، من غير وعود زيادة.</p>
          </Reveal>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f, i) => <Reveal key={f.title} delay={(i % 3) * 90} className="h-full">
              <article className="h-full rounded-2xl border border-line bg-white p-6">
                <span className="mb-4 grid size-12 place-items-center rounded-xl bg-primary-soft/70 text-primary-dark"><f.icon aria-hidden size={24} /></span>
                <h3 className="text-xl font-bold">{f.title}</h3>
                <p className="mt-2 leading-8 text-muted">{f.text}</p>
              </article>
            </Reveal>)}
          </div>
        </div>
      </section>

      <section id="start" className="mx-auto max-w-[1140px] scroll-mt-24 px-4 py-16 sm:px-6 lg:py-20">
        <Reveal><h2 className="text-3xl font-bold sm:text-4xl">تبدأ في أربع خطوات</h2></Reveal>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => <Reveal key={s.title} delay={i * 90} className="h-full">
            <article className="h-full rounded-2xl border border-line p-6">
              <p aria-hidden className="tabular text-4xl font-bold text-primary/30">{i + 1}</p>
              <h3 className="mt-3 text-xl font-bold">{s.title}</h3>
              <p className="mt-2 leading-8 text-muted">{s.text}</p>
            </article>
          </Reveal>)}
        </div>
        <Reveal>
          <div className="mt-14 rounded-2xl bg-primary px-6 py-12 text-center text-white sm:px-12">
            <h2 className="mx-auto max-w-2xl text-3xl font-bold leading-snug">من البيعة الجاية، اعرف مكسبك الحقيقي قبل ما ترجع البيت</h2>
            <p className="mx-auto mt-4 max-w-xl text-lg leading-9 text-white/85">اعمل حسابك ونشاطك، وضيف أول صنف، وسجّل أول حركة.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link to="/register" className="inline-flex min-h-14 items-center justify-center gap-2 rounded-xl bg-white px-7 text-lg font-bold text-primary-dark hover:bg-primary-soft">إنشاء حساب<ArrowLeft aria-hidden size={20} /></Link>
              <Link to="/login" className="inline-flex min-h-14 items-center justify-center rounded-xl border border-white/70 px-7 text-lg font-bold text-white hover:bg-white/10">دخول</Link>
            </div>
          </div>
        </Reveal>
      </section>
    </main>

    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-[1140px] flex-wrap items-center justify-between gap-3 px-4 py-7 text-sm text-muted sm:px-6">
        <p><span dir="ltr" className="font-bold text-primary">Vendora</span> — مخزون ومكسب حقيقي للمورّدين الصغيرين في مصر.</p>
        <p>الأرقام في الصفحة دي مثال توضيحي للحساب، مش نتائج عملاء.</p>
      </div>
    </footer>
  </div>;
}
