import { useState } from 'react';
import { api } from '../api';
import { useT } from '../i18n';
import { errText, useMe } from '../me';
import { useX } from '../strings';
import { ANSWER_LEVEL, SKILLS, Skill } from '../../shared/level';
import { LevelBadge } from './Profile';

/** The result: the estimate, why, one practice priority, and what evidence it rests on. */
export function LevelResult({ onAgain }: { onAgain: () => void }) {
  const x = useX();
  const { me } = useMe();
  const l = me?.level;
  if (!l) return null;
  return (
    <div className="stack">
      <section className="slab center">
        <p>{x.level.result}</p>
        <LevelBadge level={l.level} big />
        <p className="small">{x.level.estimate}</p>
      </section>
      <section className="card stack tight">
        <h2>{x.level.priority}</h2>
        <p className="hint">{x.level.skills[l.priority]}</p>
        <p className="action">{x.level.practice[l.priority]}</p>
      </section>
      <section className="card stack tight">
        <h2>{x.level.why}</h2>
        <ul className="bars">
          {SKILLS.map((k) => (
            <li key={k}>
              <span className="grow">{x.level.skills[k]}</span>
              <span className="meter" aria-hidden><i style={{ inlineSize: `${(l.bySkill[k] / 5) * 100}%` }} /></span>
              <b dir="ltr">{l.bySkill[k].toFixed(1)}</b>
            </li>
          ))}
        </ul>
        <p className="muted small">{x.level.scale}</p>
        <p className="muted small">{x.level.evidence} {x.level.noPenalty}</p>
      </section>
      <button className="btn" onClick={onAgain}>{x.level.again}</button>
    </div>
  );
}

export function LevelPage() {
  const t = useT();
  const x = useX();
  const { me, reload } = useMe();
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Partial<Record<Skill, number>>>({});
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!me) return <p className="muted">{t.loading}</p>;
  if (me.level && !asking) return <LevelResult onAgain={() => { setAnswers({}); setStep(0); setAsking(true); }} />;
  const skill = SKILLS[step];
  const chosen = answers[skill];
  const last = step === SKILLS.length - 1;
  const finish = async () => {
    setBusy(true);
    setErr(null);
    try { await api.saveLevel(answers as Record<string, number>); await reload(); setAsking(false); } catch (e) { setErr(errText(e, {}, t.errors)); } finally { setBusy(false); }
  };
  return (
    <div className="stack">
      <h1>{x.level.title}</h1>
      {step === 0 && <p className="muted">{x.level.intro}</p>}
      <div className="steps" role="progressbar" aria-valuemin={1} aria-valuemax={SKILLS.length} aria-valuenow={step + 1}>
        {SKILLS.map((k, i) => <i key={k} className={i <= step ? 'on' : ''} />)}
      </div>
      <fieldset>
        <legend>{x.level.questions[skill]}</legend>
        <div className="choices one">
          {x.level.options[skill].map((label, i) => (
            <label key={i} className={`choice ${chosen === i ? 'on' : ''}`}>
              <input type="radio" name={skill} checked={chosen === i} onChange={() => setAnswers((a) => ({ ...a, [skill]: i }))} />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {err && <p className="notice error" role="alert">{err}</p>}
      <div className="row">
        {step > 0 && <button className="btn" onClick={() => setStep(step - 1)}>{x.level.prev}</button>}
        {last
          ? <button className="btn primary grow" disabled={chosen === undefined || busy} onClick={finish}>{x.level.finish}</button>
          : <button className="btn primary grow" disabled={chosen === undefined} onClick={() => setStep(step + 1)}>{x.level.next}</button>}
      </div>
      <p className="muted small">{x.level.scale}</p>
    </div>
  );
}
void ANSWER_LEVEL;
