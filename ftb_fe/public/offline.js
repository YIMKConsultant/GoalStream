// offline.html: retry on click, and come back by itself when the connection returns.
document.getElementById('retry').addEventListener('click', function () { location.reload(); });
window.addEventListener('online', function () { location.reload(); });
