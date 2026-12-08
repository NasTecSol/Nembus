import { CommonModule } from '@angular/common';
import { Component, Input, Output, EventEmitter } from '@angular/core';
import { FormsModule } from '@angular/forms';

@Component({
    selector: 'app-numberpad',
    imports: [CommonModule, FormsModule],
    templateUrl: './numberpad.component.html',
})
export class NumberPadComponent {
    @Input() value: string = ''; // Current input value
    @Input() allowDecimal: boolean = true;

    @Output() valueChange = new EventEmitter<string>();
    @Output() enterPressed = new EventEmitter<string>();

    public buttons: string[] = [
        '7',
        '8',
        '9',
        '4',
        '5',
        '6',
        '1',
        '2',
        '3',
        '.',
        '0',
    ];

    onButtonClick(btn: string) {
        if (btn === '.' && !this.allowDecimal) {
            return;
        } else if (btn === '.' && this.value.includes('.')) {
            return;
        } else {
            this.value += btn;
        }
        this.valueChange.emit(this.value);
    }

    decrementValue() {
        this.value = this.value.slice(0, -1);
        this.valueChange.emit(this.value);
    }
    onBackspace() {
        this.value = '';
        this.valueChange.emit(this.value);
    }

    onEnter() {
        this.enterPressed.emit(this.value);
    }
}
