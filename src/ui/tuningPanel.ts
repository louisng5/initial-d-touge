import {
  cloneDefaultTuning,
  PhysicsTuningParams,
  sanitizeTuning,
  saveTuning,
  TUNING_FIELDS,
  TuningFieldDef,
} from '../physics/tuningParams';

const GROUP_TITLES: Record<TuningFieldDef['group'], string> = {
  steering: '1. 車頭轉向 & 速度曲線 (Heading)',
  drift: '2. 漂移慣性 & 龍骨抓地 (Drift / Keel)',
  power: '3. 動力、煞車 & 車身傾側 (Power / Roll)',
};

export class TuningPanel {
  private panelEl: HTMLElement;
  private bodyEl: HTMLElement;
  private curveCanvas: HTMLCanvasElement;
  private curveCtx: CanvasRenderingContext2D;
  private statusEl: HTMLElement;
  private jsonAreaWrap: HTMLElement;
  private jsonTextarea: HTMLTextAreaElement;

  private params: PhysicsTuningParams;
  private onChange: (params: PhysicsTuningParams) => void;
  private inputs = new Map<
    keyof PhysicsTuningParams,
    { range: HTMLInputElement; num: HTMLInputElement }
  >();

  public visible = false;

  constructor(
    initialParams: PhysicsTuningParams,
    onChange: (params: PhysicsTuningParams) => void
  ) {
    this.params = { ...initialParams };
    this.onChange = onChange;

    this.panelEl = document.getElementById('tuning-panel')!;
    this.bodyEl = document.getElementById('tuning-body')!;
    this.curveCanvas = document.getElementById('tuning-curve-canvas') as HTMLCanvasElement;
    this.curveCtx = this.curveCanvas.getContext('2d')!;
    this.statusEl = document.getElementById('tuning-status')!;
    this.jsonAreaWrap = document.getElementById('tuning-json-wrap')!;
    this.jsonTextarea = document.getElementById('tuning-json-input') as HTMLTextAreaElement;

    this.buildFields();
    this.bindToolbar();
    this.drawCurve(0, false);
  }

  public getParams(): PhysicsTuningParams {
    return this.params;
  }

  public toggle(forceState?: boolean) {
    this.visible = forceState !== undefined ? forceState : !this.visible;
    this.panelEl.classList.toggle('hidden', !this.visible);
    if (this.visible) {
      this.drawCurve(0, false);
    }
  }

  private setStatus(msg: string) {
    this.statusEl.textContent = msg;
  }

  private buildFields() {
    this.bodyEl.innerHTML = '';
    const groups: TuningFieldDef['group'][] = ['steering', 'drift', 'power'];

    for (const grp of groups) {
      const section = document.createElement('div');
      section.className = 'tuning-group';

      const heading = document.createElement('div');
      heading.className = 'tuning-group-title';
      heading.textContent = GROUP_TITLES[grp];
      section.appendChild(heading);

      for (const field of TUNING_FIELDS.filter((f) => f.group === grp)) {
        const row = document.createElement('div');
        row.className = 'tuning-row';
        row.title = field.hint;

        const top = document.createElement('div');
        top.className = 'tuning-row-top';

        const lbl = document.createElement('label');
        lbl.className = 'tuning-label';
        lbl.textContent = field.label;

        const valBox = document.createElement('div');
        valBox.className = 'tuning-val-box';

        const num = document.createElement('input');
        num.type = 'number';
        num.className = 'tuning-num';
        num.min = String(field.min);
        num.max = String(field.max);
        num.step = String(field.step);
        num.value = this.params[field.key].toFixed(field.decimals);

        valBox.appendChild(num);
        if (field.unit) {
          const u = document.createElement('span');
          u.className = 'tuning-unit';
          u.textContent = field.unit;
          valBox.appendChild(u);
        }

        top.appendChild(lbl);
        top.appendChild(valBox);

        const range = document.createElement('input');
        range.type = 'range';
        range.className = 'tuning-range';
        range.min = String(field.min);
        range.max = String(field.max);
        range.step = String(field.step);
        range.value = String(this.params[field.key]);

        const applyValue = (rawVal: number) => {
          if (!Number.isFinite(rawVal)) return;
          const clamped = Math.max(field.min, Math.min(field.max, rawVal));
          this.params[field.key] = clamped;
          range.value = String(clamped);
          num.value = clamped.toFixed(field.decimals);
          saveTuning(this.params);
          this.onChange(this.params);
          this.drawCurve(0, false);
        };

        range.addEventListener('input', () => {
          applyValue(parseFloat(range.value));
        });
        // Release focus after dragging so Space / WASD immediately drive the car!
        range.addEventListener('change', () => range.blur());
        range.addEventListener('pointerup', () => range.blur());

        num.addEventListener('change', () => {
          applyValue(parseFloat(num.value));
          num.blur();
        });

        row.appendChild(top);
        row.appendChild(range);
        section.appendChild(row);

        this.inputs.set(field.key, { range, num });
      }

      this.bodyEl.appendChild(section);
    }
  }

  private syncAllInputs() {
    for (const field of TUNING_FIELDS) {
      const pair = this.inputs.get(field.key);
      if (!pair) continue;
      pair.range.value = String(this.params[field.key]);
      pair.num.value = this.params[field.key].toFixed(field.decimals);
    }
  }

  private bindToolbar() {
    document.getElementById('btn-tuning-close')?.addEventListener('click', () => {
      this.toggle(false);
    });

    document.getElementById('btn-tuning-copy')?.addEventListener('click', async () => {
      const json = JSON.stringify(this.params, null, 2);
      try {
        await navigator.clipboard.writeText(json);
        this.setStatus('已複製 JSON！直接貼畀我即可套用成預設參數');
      } catch {
        this.jsonAreaWrap.classList.remove('hidden');
        this.jsonTextarea.value = json;
        this.jsonTextarea.select();
        this.setStatus('請手動 Ctrl/Cmd+C 複製下面 JSON');
      }
    });

    document.getElementById('btn-tuning-import')?.addEventListener('click', () => {
      const willShow = this.jsonAreaWrap.classList.contains('hidden');
      this.jsonAreaWrap.classList.toggle('hidden', !willShow);
      if (willShow) {
        this.jsonTextarea.value = JSON.stringify(this.params, null, 2);
        this.jsonTextarea.focus();
      }
    });

    document.getElementById('btn-tuning-apply-json')?.addEventListener('click', () => {
      try {
        const parsed = JSON.parse(this.jsonTextarea.value) as Partial<PhysicsTuningParams>;
        this.params = sanitizeTuning(parsed);
        this.syncAllInputs();
        saveTuning(this.params);
        this.onChange(this.params);
        this.drawCurve(0, false);
        this.jsonAreaWrap.classList.add('hidden');
        this.setStatus('已成功匯入並即時套用參數！');
      } catch {
        this.setStatus('JSON 格式錯誤，請檢查括號或逗號');
      }
    });

    document.getElementById('btn-tuning-reset')?.addEventListener('click', () => {
      this.params = cloneDefaultTuning();
      this.syncAllInputs();
      saveTuning(this.params);
      this.onChange(this.params);
      this.drawCurve(0, false);
      this.setStatus('已還原全部預設參數');
    });
  }

  /**
   * Live Speed vs Turn-Rate Curve preview (0..160 km/h) with live car speed dot!
   */
  public drawCurve(currentSpeedKmh: number, isDrifting: boolean) {
    if (!this.visible) return;
    const ctx = this.curveCtx;
    const w = this.curveCanvas.width;
    const h = this.curveCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const padL = 30;
    const padR = 10;
    const padT = 12;
    const padB = 20;
    const gw = w - padL - padR;
    const gh = h - padT - padB;
    const maxKmh = 160;
    const maxRad = 3.2;

    const toX = (kmh: number) => padL + (Math.min(maxKmh, Math.max(0, kmh)) / maxKmh) * gw;
    const toY = (rad: number) => padT + (1 - Math.min(maxRad, Math.max(0, rad)) / maxRad) * gh;

    // Background grid
    ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
    ctx.fillRect(padL, padT, gw, gh);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    for (const kmh of [40, 80, 120, 160]) {
      const x = toX(kmh);
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + gh);
      ctx.stroke();
    }
    for (const r of [1.0, 2.0, 3.0]) {
      const y = toY(r);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + gw, y);
      ctx.stroke();
    }

    const tp = this.params;
    const evalTurn = (kmh: number, drifting: boolean) => {
      const ramp = Math.min(1, Math.max(0, kmh / Math.max(1, tp.crawlRampKmh)));
      const span = Math.max(5, tp.curveHighKmh - tp.curveLowKmh);
      const t = Math.min(1, Math.max(0, (kmh - tp.curveLowKmh) / span));
      const base = drifting
        ? tp.driftTurnLow + (tp.driftTurnHigh - tp.driftTurnLow) * t
        : tp.gripTurnLow + (tp.gripTurnHigh - tp.gripTurnLow) * t;
      return Math.min(tp.maxYawRateCap, base * ramp);
    };

    // Max yaw cap dashed red line
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = 'rgba(248, 113, 113, 0.65)';
    ctx.beginPath();
    const capY = toY(tp.maxYawRateCap);
    ctx.moveTo(padL, capY);
    ctx.lineTo(padL + gw, capY);
    ctx.stroke();
    ctx.restore();

    // Grip curve (cyan)
    ctx.beginPath();
    for (let kmh = 0; kmh <= maxKmh; kmh += 2) {
      const x = toX(kmh);
      const y = toY(evalTurn(kmh, false));
      if (kmh === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Drift curve (amber)
    ctx.beginPath();
    for (let kmh = 0; kmh <= maxKmh; kmh += 2) {
      const x = toX(kmh);
      const y = toY(evalTurn(kmh, true));
      if (kmh === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Live car speed dot!
    if (currentSpeedKmh > 1) {
      const cx = toX(currentSpeedKmh);
      const cy = toY(evalTurn(currentSpeedKmh, isDrifting));
      ctx.beginPath();
      ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = isDrifting ? '#fde047' : '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ef4444';
      ctx.stroke();
    }

    // Axis labels
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 9px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (const kmh of [0, 40, 80, 120, 160]) {
      ctx.fillText(`${kmh}`, toX(kmh), h - 5);
    }
    ctx.textAlign = 'right';
    for (const r of [0, 1, 2, 3]) {
      ctx.fillText(`${r}`, padL - 4, toY(r) + 3);
    }

    // Legend
    ctx.textAlign = 'right';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('GRIP', w - 50, padT + 10);
    ctx.fillStyle = '#f59e0b';
    ctx.fillText('DRIFT', w - 14, padT + 10);
  }
}
