const list = document.getElementById('list');
window.mikuHost.onPickerSources((sources) => {
  list.replaceChildren();
  for (const s of sources) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'src';
    if (s.thumb) {
      const img = document.createElement('img');
      img.src = s.thumb;
      img.alt = '';
      b.append(img);
    }
    const label = document.createElement('span');
    label.textContent = (s.screen ? 'Screen: ' : 'Window: ') + s.name;
    b.append(label);
    b.addEventListener('click', () => window.mikuHost.pickerChoose(s.id));
    list.append(b);
  }
  list.querySelector('button')?.focus();
});
document.getElementById('cancel').addEventListener('click', () => window.mikuHost.pickerChoose(null));
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.mikuHost.pickerChoose(null); });
