// Teks progres download per unit, mis. "Langkah 3/5: membaca Data Log — halaman 12 dari 92 (13%)"
const STEP_LABELS = { system: "System Log", config: "Config Log", data: "Data Log", gda_vital: "GDA Vital", gda_nonvital: "GDA Non-Vital" };
const STEP_ORDER = Object.keys(STEP_LABELS);

const stepText = (name, verb) => `Langkah ${STEP_ORDER.indexOf(name) + 1}/${STEP_ORDER.length}: ${verb} ${STEP_LABELS[name]}`;
const percentOf = (done, total) => (total > 0 ? Math.min(100, Math.round((done / total) * 100)) : undefined);
const kb = (bytes) => `${Math.round(bytes / 1024)} KB`;

/**
 * @callback Report
 * @param {string} message
 * @param {number} [percent] undefined = tanpa bar persen
 * @param {boolean} [live] true = hanya memperbarui baris progres (per halaman / per KB), tidak masuk log aktivitas
 */

module.exports = { STEP_LABELS, stepText, percentOf, kb };
