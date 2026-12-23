try {
  const response = await fetch('/hermes-qa/team/me', { credentials: 'same-origin', cache: 'no-store' });
  if (response.ok) location.replace('/hermes-qa/');
} catch {
  document.getElementById('loginStatus').textContent = '登录状态暂不可验证，你仍可点击飞书授权登录继续。';
}
