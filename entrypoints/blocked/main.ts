const back = document.getElementById('back') as HTMLButtonElement;
back.hidden = history.length <= 1;
back.addEventListener('click', () => history.back());
