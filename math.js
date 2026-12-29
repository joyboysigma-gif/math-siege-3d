/**
 * Math Engine for 3D Brain-Training Tower Defense Game
 */

export function generateQuestion(tier, operator) {
  let num1 = 0;
  let num2 = 0;
  let answer = 0;
  let displayOperator = '';

  switch (operator) {
    case 'add':
      displayOperator = '+';
      if (tier === 1) {
        // Easy: 1 to 20
        num1 = Math.floor(Math.random() * 15) + 3;
        num2 = Math.floor(Math.random() * 15) + 3;
      } else if (tier === 2) {
        // Medium: 20 to 100
        num1 = Math.floor(Math.random() * 40) + 15;
        num2 = Math.floor(Math.random() * 40) + 15;
      } else {
        // Hard: 100 to 500
        num1 = Math.floor(Math.random() * 200) + 100;
        num2 = Math.floor(Math.random() * 200) + 100;
      }
      answer = num1 + num2;
      break;

    case 'subtract':
      displayOperator = '-';
      if (tier === 1) {
        // Easy: 1 to 20
        num1 = Math.floor(Math.random() * 15) + 5;
        num2 = Math.floor(Math.random() * num1); // guarantees result >= 0
      } else if (tier === 2) {
        // Medium: 30 to 100
        num1 = Math.floor(Math.random() * 70) + 30;
        num2 = Math.floor(Math.random() * (num1 - 10)) + 5;
      } else {
        // Hard: 100 to 600
        num1 = Math.floor(Math.random() * 400) + 200;
        num2 = Math.floor(Math.random() * (num1 - 50)) + 30;
      }
      answer = num1 - num2;
      break;

    case 'multiply':
      displayOperator = '×';
      if (tier === 1) {
        // Easy: 2 to 10
        num1 = Math.floor(Math.random() * 8) + 2;
        num2 = Math.floor(Math.random() * 8) + 2;
      } else if (tier === 2) {
        // Medium: 11 to 15 * 2 to 9
        num1 = Math.floor(Math.random() * 5) + 11;
        num2 = Math.floor(Math.random() * 8) + 2;
      } else {
        // Hard: 12 to 25 * 11 to 20
        num1 = Math.floor(Math.random() * 14) + 12;
        num2 = Math.floor(Math.random() * 10) + 11;
      }
      answer = num1 * num2;
      break;

    case 'divide':
      displayOperator = '÷';
      if (tier === 1) {
        // Easy: answer is 2-10, divisor is 2-10
        const divisor = Math.floor(Math.random() * 8) + 2;
        const targetAnswer = Math.floor(Math.random() * 8) + 2;
        num1 = divisor * targetAnswer; // numerator
        num2 = divisor; // denominator
        answer = targetAnswer;
      } else if (tier === 2) {
        // Medium: answer is 10-20, divisor is 3-12
        const divisor = Math.floor(Math.random() * 10) + 3;
        const targetAnswer = Math.floor(Math.random() * 11) + 10;
        num1 = divisor * targetAnswer;
        num2 = divisor;
        answer = targetAnswer;
      } else {
        // Hard: answer is 11-30, divisor is 11-25
        const divisor = Math.floor(Math.random() * 15) + 11;
        const targetAnswer = Math.floor(Math.random() * 20) + 11;
        num1 = divisor * targetAnswer;
        num2 = divisor;
        answer = targetAnswer;
      }
      break;
  }

  return {
    question: `${num1} ${displayOperator} ${num2} = ?`,
    answer: answer
  };
}
