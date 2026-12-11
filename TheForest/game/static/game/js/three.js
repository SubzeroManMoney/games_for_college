let THREE = null;
try {
  THREE = await import("../vendor/three.module.js");
} catch (e) {
  try {
    THREE = await import("https://unpkg.com/three@0.160.0/build/three.module.js");
  } catch (e2) {
    const el = document.getElementById("joinError");
    if (el) el.textContent = "Не удалось загрузить Three.js. Запустите tools/get_three.py или подключите интернет.";
    throw e2;
  }
}
export default THREE;