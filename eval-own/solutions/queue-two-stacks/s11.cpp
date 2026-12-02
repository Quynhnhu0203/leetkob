#include <iostream>
#include <stack>
using namespace std;

class TwoStackQueue {
private:
    stack<int> inStack;
    stack<int> outStack;
public:
    void enqueue(int val) {
        inStack.push(val);
    }
    int dequeue() {
        if (outStack.empty()) {
            while (!inStack.empty()) {
                outStack.push(inStack.top());
                inStack.pop();
            }
        }
        int res = outStack.top();
        outStack.pop();
        return res;
    }
};

int main() {
    int q;
    if (!(cin >> q)) return 0;
    TwoStackQueue queue;
    while (q--) {
        int t;
        cin >> t;
        if (t == 1) {
            int x;
            cin >> x;
            queue.enqueue(x);
        } else if (t == 2) {
            cout << queue.dequeue() << "\n";
        }
    }
    return 0;
}
