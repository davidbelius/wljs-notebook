// Woxi owns the expression and the bindings. Only numbers travel back from
// the controls. A saved cell carries its initial frame for offline display.
if (!customElements.get('wljs-woxi-sliders')) {
  const decode = encoded => JSON.parse(new TextDecoder().decode(
    Uint8Array.from(atob(encoded), character => character.charCodeAt(0))
  ));

  customElements.define('wljs-woxi-sliders', class extends HTMLElement {
    connectedCallback() {
      if (this.initialized) return;
      this.initialized = true;
      const data = decode(this.dataset.widget);
      this.widget = data.widget;
      this.kernel = data.kernel;
      this.inputs = data.controls.map(control => {
        const row = document.createElement('label');
        row.style.display = 'flex';
        row.style.gap = '0.75em';
        row.style.alignItems = 'center';
        if (Array.isArray(control.choices)) {
          const select = document.createElement('select');
          select.setAttribute('aria-label', control.label);
          control.choices.forEach((label, index) => select.add(new Option(label, String(index))));
          select.selectedIndex = control.initial;
          select.addEventListener('change', () => this.refresh());
          row.append(control.label, select);
          this.append(row);
          return select;
        }
        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = control.min;
        slider.max = control.max;
        slider.step = control.step ?? 'any';
        if (control.reversed) slider.dir = 'rtl';
        slider.value = control.initial;
        slider.setAttribute('aria-label', control.label);
        const position = document.createElement('span');
        position.textContent = slider.value;
        slider.addEventListener('input', () => {
          position.textContent = slider.value;
          this.refresh();
        });
        row.append(control.label, slider, position);
        this.append(row);
        return slider;
      });
      this.output = document.createElement('output');
      this.append(this.output);
      this.render(data.initial);
    }

    render(frame) {
      if (frame.kind === 'svg') {
        const image = document.createElement('img');
        image.alt = 'Woxi graphic';
        image.style.maxWidth = '100%';
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(frame.data);
        this.output.replaceChildren(image);
      } else {
        this.output.textContent = frame.error ?? frame.data;
      }
    }

    // At most one request in flight. A fast drag only needs its newest
    // position rendered once the worker is available.
    async refresh() {
      this.pending = true;
      if (this.busy) return;
      this.busy = true;
      try {
        while (this.pending && this.isConnected) {
          this.pending = false;
          const values = this.inputs.map(input => Number(input.value));
          const response = await server.io.fetch('CoffeeLiqueur`Notebook`Woxi`Private`update',
            [this.kernel, this.widget, values]);
          // ServerIO returns an ExpressionJSON string literal, just like
          // the arguments passed to ordinary WLJS renderers.
          const frame = decode(await interpretate(response, {}));
          if (!this.pending && this.isConnected) this.render(frame);
        }
      } catch {
        this.output.textContent = 'Cannot update the control. Evaluate the cell again.';
      } finally {
        this.busy = false;
      }
    }
  });
}
