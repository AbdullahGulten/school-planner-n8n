// The tokens tab. A value goes to the server once and is never shown again.
import { call } from './state.js';
import { $, element, formatMoment, say } from './ui.js';

function secretForm({ name, label, help, updated }) {
  const input = element('input', { type: 'password', autocomplete: 'off', placeholder: 'Nieuwe waarde plakken', disabled: !updated });
  const button = element('button', { text: 'Testen en opslaan', disabled: !updated });
  const changed = element('span', {
    className: 'soft',
    text: updated ? `Laatst gewijzigd: ${formatMoment(updated)}` : 'Staat uit. Aanzetten gaat met Terraform, zie de README.',
  });
  const message = element('p', { className: 'message', role: 'status' });

  button.onclick = async () => {
    button.disabled = true;
    say(message, 'Bezig met testen…', 'message');
    try {
      const result = await call('PUT', '/api/secret', { name, value: input.value });
      input.value = '';
      changed.textContent = `Laatst gewijzigd: ${formatMoment(result.updated)}`;
      say(message, 'Werkt en staat in Key Vault. De planner gebruikt hem binnen ongeveer 30 minuten.', 'message good');
    } catch (error) {
      say(message, error.message, 'message bad');
    }
    button.disabled = false;
  };
  return element('div', { className: 'secret' },
    element('label', {}, `${label} `, element('span', { className: 'soft', text: help }), input),
    element('div', { className: 'head' }, changed, button),
    message);
}

export const showSecrets = (secrets) => $('secrets').replaceChildren(...secrets.map(secretForm));
